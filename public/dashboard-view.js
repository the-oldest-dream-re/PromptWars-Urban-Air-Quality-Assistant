import { summarizeSelectedImpact } from '/impact-math.js';
import { appendCitationsInto } from '/chat-view.js';

export function formatCoords(lat, lon) {
  const nLat = Number(lat);
  const nLon = Number(lon);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) return 'Coordinates unavailable';
  const latStr = `${Math.abs(nLat).toFixed(2)}°${nLat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(nLon).toFixed(2)}°${nLon >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}

export function renderDiurnalSvg(container, diurnal, theme) {
  const width = 560;
  const height = 136;
  const padL = 32;
  const padR = 10;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(40, ...diurnal.hourly.map((h) => h.pm25)) * 1.1;

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.style.width = '100%';
  svg.style.height = 'auto';

  const barW = plotW / 24;
  const startW = diurnal.bestWindow.startHour;
  const endW = diurnal.bestWindow.endHour;
  const isDark = theme === 'dark';

  const highlight = document.createElementNS(ns, 'rect');
  highlight.setAttribute('x', String(padL + startW * barW));
  highlight.setAttribute('y', String(padT));
  highlight.setAttribute('width', String((endW - startW) * barW));
  highlight.setAttribute('height', String(plotH));
  highlight.setAttribute('fill', isDark ? 'rgba(20, 184, 166, 0.18)' : '#d1fae5');
  highlight.setAttribute('rx', '4');
  svg.appendChild(highlight);

  diurnal.hourly.forEach((pt, idx) => {
    const barH = Math.max(4, (pt.pm25 / maxVal) * plotH);
    const x = padL + idx * barW + 2;
    const y = padT + plotH - barH;
    const inWindow = idx >= startW && idx < endW;

    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', x.toFixed(1));
    rect.setAttribute('y', y.toFixed(1));
    rect.setAttribute('width', Math.max(4, barW - 4).toFixed(1));
    rect.setAttribute('height', barH.toFixed(1));
    rect.setAttribute('rx', '2');
    rect.setAttribute('fill', inWindow ? (isDark ? '#2dd4bf' : '#0f766e') : pt.inversionTrapped ? '#f59e0b' : '#64748b');

    const title = document.createElementNS(ns, 'title');
    title.textContent = `${pt.label} · ~${pt.pm25} µg/m³ PM2.5 (AQI ${pt.aqi})`;
    rect.appendChild(title);
    svg.appendChild(rect);

    if (idx % 3 === 0) {
      const lbl = document.createElementNS(ns, 'text');
      lbl.setAttribute('x', (x + barW / 2 - 2).toFixed(1));
      lbl.setAttribute('y', String(height - 5));
      lbl.setAttribute('font-size', '9');
      lbl.setAttribute('text-anchor', 'middle');
      lbl.setAttribute('fill', isDark ? '#94a3b8' : '#52636b');
      lbl.textContent = `${String(idx).padStart(2, '0')}h`;
      svg.appendChild(lbl);
    }
  });

  const yMaxLbl = document.createElementNS(ns, 'text');
  yMaxLbl.setAttribute('x', '2');
  yMaxLbl.setAttribute('y', String(padT + 8));
  yMaxLbl.setAttribute('font-size', '9');
  yMaxLbl.setAttribute('fill', isDark ? '#94a3b8' : '#52636b');
  yMaxLbl.textContent = `${Math.round(maxVal)}`;
  svg.appendChild(yMaxLbl);

  container.replaceChildren(svg);
}

export function renderImpactSummary(els, baseline, actions, selectedIds, t) {
  if (!baseline) return;
  const summary = summarizeSelectedImpact(baseline, actions, selectedIds);
  const fmtStr = (pattern, vars) => String(pattern || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));

  els.selectedCountBadge.textContent = String(summary.selectedCount);
  els.indoorBefore.textContent = String(baseline.indoorPm25);
  els.indoorAfter.textContent = String(summary.projectedIndoorPm25);
  els.whoComparison.textContent =
    summary.projectedIndoorPm25 <= 15
      ? t.whoSafeTarget
      : fmtStr(t.whoRatioPattern, {
          before: (baseline.indoorPm25 / 15).toFixed(1),
          after: (summary.projectedIndoorPm25 / 15).toFixed(1)
        });

  els.doseBefore.textContent = String(baseline.dailyInhaledUg);
  els.doseAfter.textContent = String(summary.projectedDailyDoseUg);
  els.doseReductionPct.textContent = `${summary.doseReductionPct}%`;
  if (els.doseSubLine) {
    els.doseSubLine.textContent = fmtStr(t.cleanerAirPattern, { pct: `${summary.doseReductionPct}%` }).replace('%%', '%');
  }

  els.pm25AvoidedWeek.textContent = summary.pm25AvoidedGWeek.toFixed(1);
  els.noxAvoidedWeek.textContent = summary.noxAvoidedGWeek.toFixed(1);
  if (els.noxSubLine) {
    els.noxSubLine.textContent = fmtStr(t.noxAvoidedPattern, { nox: summary.noxAvoidedGWeek.toFixed(1) });
  }
  els.co2SavedMonth.textContent = String(summary.co2SavedKgMonth);
  els.blockPm25Kg.textContent = String(summary.community50HouseholdsPm25KgMonth);
  if (els.blockSubLine) {
    els.blockSubLine.textContent = fmtStr(t.blockPm25Pattern, { kg: summary.community50HouseholdsPm25KgMonth });
  }
}

export function renderBriefingView(els, data, t) {
  els.briefingSourceLabel.textContent = data.mode === 'gemini_4_hydrogen' ? t.briefingSourceLive : t.briefingSourceLocal;
  els.aiWarningTag.textContent = data.aiWarning || '';
  els.aiWarningTag.classList.toggle('hidden', !data.aiWarning);

  const insights = data.aiInsights || {};
  els.executiveSummary.textContent = insights.executiveSummary || '';

  els.scheduleStrip.replaceChildren();
  for (const slot of insights.dailyScheduleHighlights || []) {
    const div = document.createElement('div');
    div.className = 'schedule-slot';
    const h4 = document.createElement('h4');
    h4.textContent = slot.timeBlock;
    const p = document.createElement('p');
    p.textContent = slot.action;
    const sm = document.createElement('small');
    sm.textContent = slot.impactReason;
    div.append(h4, p, sm);
    els.scheduleStrip.appendChild(div);
  }

  const hasCits = appendCitationsInto(els.briefingCitations, insights.citations || [], {
    prefix: 'Source: ',
    replace: true
  });
  els.briefingCitations.classList.toggle('hidden', !hasCits);
}

export function renderActionsView(els, { activeTab, actions, selectedIds, t, onToggleAction }) {
  const isCommunity = activeTab === 'community';
  els.actionsList.classList.toggle('hidden', isCommunity);
  els.communityPanel.classList.toggle('hidden', !isCommunity);
  if (isCommunity) return;

  els.actionsList.replaceChildren();
  for (const act of actions.filter((a) => a.category === activeTab)) {
    const enabled = selectedIds.has(act.id);
    const card = document.createElement('article');
    card.className = `action-card ${enabled ? 'enabled' : ''}`;

    const top = document.createElement('div');
    top.className = 'action-top';
    const label = document.createElement('label');
    label.className = 'action-toggle-label';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = enabled;
    checkbox.addEventListener('change', () => {
      card.classList.toggle('enabled', checkbox.checked);
      onToggleAction(act.id, checkbox.checked);
    });

    const title = document.createElement('h3');
    title.className = 'action-title';
    title.textContent = act.title;
    label.append(checkbox, title);

    const badge = document.createElement('span');
    badge.className = 'action-badge';
    badge.textContent = act.badge;
    top.append(label, badge);

    const summary = document.createElement('p');
    summary.className = 'action-summary';
    summary.textContent = act.summary;

    const directLine = document.createElement('p');
    directLine.className = 'action-direct-line';
    const directStrong = document.createElement('strong');
    directStrong.textContent = `${t.directImpactPrefix} `;
    directLine.append(directStrong, document.createTextNode(act.directImpact));

    const details = document.createElement('details');
    details.className = 'why-details';
    const detSum = document.createElement('summary');
    detSum.textContent = t.whyWorksSummary;

    const detBody = document.createElement('div');
    detBody.className = 'why-details-body';

    const makeLine = (heading, text) => {
      const p = document.createElement('p');
      const st = document.createElement('strong');
      st.textContent = `${heading} `;
      p.append(st, document.createTextNode(text));
      return p;
    };

    const metrics = document.createElement('div');
    metrics.className = 'action-metrics';
    [
      act.impacts.doseReductionUg > 0 ? `-${act.impacts.doseReductionUg} µg/day PM2.5` : null,
      act.impacts.indoorPm25Drop > 0 ? `-${act.impacts.indoorPm25Drop} µg/m³` : null,
      act.impacts.pm25AvoidedGWeek > 0 ? `-${act.impacts.pm25AvoidedGWeek} g PM2.5/wk` : null,
      act.impacts.noxAvoidedGWeek > 0 ? `-${act.impacts.noxAvoidedGWeek} g NOₓ/wk` : null,
      act.impacts.co2SavedKgMonth > 0 ? `-${act.impacts.co2SavedKgMonth} kg CO₂e/mo` : null
    ]
      .filter(Boolean)
      .forEach((pText) => {
        const span = document.createElement('span');
        span.className = 'delta-pill';
        span.textContent = pText;
        metrics.appendChild(span);
      });

    detBody.append(makeLine(t.whyItMattersLabel, act.cause), makeLine(t.howItWorksLabel, act.mechanism), metrics);
    details.append(detSum, detBody);
    card.append(top, summary, directLine, details);
    els.actionsList.appendChild(card);
  }
}

export function renderPactBox(pactOutputEl, pact, t) {
  const box = document.createElement('div');
  box.className = 'pact-box';

  const h4 = document.createElement('h4');
  h4.textContent = pact.title;

  const aud = document.createElement('p');
  aud.className = 'muted-text';
  aud.textContent = `${t.pactForPrefix} ${pact.audience}`;

  const ul = document.createElement('ul');
  for (const pledge of pact.pledges || []) {
    const li = document.createElement('li');
    li.textContent = pledge;
    ul.appendChild(li);
  }

  const imp = document.createElement('p');
  const impStrong = document.createElement('strong');
  impStrong.textContent = `${t.pactImpactPrefix} `;
  imp.append(impStrong, document.createTextNode(pact.estimatedImpact));

  const outreach = document.createElement('div');
  outreach.className = 'outreach-box';
  const msgLabel = document.createElement('strong');
  msgLabel.textContent = `${t.pactMsgPrefix} `;
  const msgText = document.createElement('p');
  msgText.textContent = pact.outreachMessage;

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn btn-outline btn-sm';
  copyBtn.textContent = t.copyMsgBtn;
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(pact.outreachMessage);
      copyBtn.textContent = t.copiedMsgBtn;
      setTimeout(() => { copyBtn.textContent = t.copyMsgBtn; }, 1800);
    } catch {
      copyBtn.textContent = t.copyMsgBtn;
    }
  });

  outreach.append(msgLabel, msgText, copyBtn);
  box.append(h4, aud, ul, imp, outreach);
  pactOutputEl.replaceChildren(box);
}
