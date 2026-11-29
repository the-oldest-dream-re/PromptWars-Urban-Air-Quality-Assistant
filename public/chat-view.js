/**
 * Safe DOM rendering helpers for ClearHearth AI chat, citations, tool traces, and SSE parsing.
 */

export function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function appendInlineFormatted(target, line) {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      target.appendChild(target.ownerDocument.createTextNode(line.slice(lastIndex, match.index)));
    }
    const token = match[0];
    const tag = token.startsWith('**') ? 'strong' : 'em';
    const el = target.ownerDocument.createElement(tag);
    el.textContent = tag === 'strong' ? token.slice(2, -2) : token.slice(1, -1);
    target.appendChild(el);
    lastIndex = match.index + token.length;
  }
  if (lastIndex < line.length) {
    target.appendChild(target.ownerDocument.createTextNode(line.slice(lastIndex)));
  }
}

export function renderMarkdownInto(container, text) {
  const doc = container.ownerDocument;
  const lines = String(text || '').split(/\r?\n/);
  let currentList = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      currentList = null;
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[-•*]|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      if (!currentList) {
        currentList = doc.createElement('ul');
        container.appendChild(currentList);
      }
      const li = doc.createElement('li');
      appendInlineFormatted(li, bulletMatch[1]);
      currentList.appendChild(li);
      continue;
    }

    currentList = null;
    const p = doc.createElement('p');
    appendInlineFormatted(p, trimmed.replace(/^#{1,4}\s+/, ''));
    container.appendChild(p);
  }
}

export function buildToolTraceRow(doc, toolTrace) {
  if (!Array.isArray(toolTrace) || toolTrace.length === 0) return null;
  const traceRow = doc.createElement('div');
  traceRow.className = 'agent-tool-trace';
  for (const stepText of toolTrace) {
    const pill = doc.createElement('span');
    pill.className = 'agent-trace-pill';
    pill.textContent = `✦ ${stepText}`;
    traceRow.appendChild(pill);
  }
  return traceRow;
}

export function appendCitationsInto(container, citations, { prefix = '', replace = false } = {}) {
  if (replace) container.replaceChildren();
  const valid = (Array.isArray(citations) ? citations : []).filter((c) => c && isSafeHttpUrl(c.url));
  if (valid.length === 0) return false;

  const doc = container.ownerDocument;
  for (const cit of valid) {
    const a = doc.createElement('a');
    a.href = cit.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${prefix}${cit.title || cit.url}`;
    container.appendChild(a);
  }
  return true;
}

export function renderStreamingState(bubble, { toolTrace = [], text = '', statusNote = '' }) {
  const doc = bubble.ownerDocument;
  bubble.replaceChildren();

  const traceRow = buildToolTraceRow(doc, toolTrace);
  if (traceRow) bubble.appendChild(traceRow);

  const body = doc.createElement('div');
  body.className = 'chat-rich-body';
  if (text) {
    renderMarkdownInto(body, text);
  } else {
    const p = doc.createElement('p');
    p.textContent = statusNote || 'AI Agent thinking & running live tools...';
    body.appendChild(p);
  }
  bubble.appendChild(body);
}

export function renderAssistantPayload(
  bubble,
  { answer, citations = [], toolTrace = [], focusLocation = null, aiWarning = null, onFocusLocation = null }
) {
  const doc = bubble.ownerDocument;
  bubble.replaceChildren();

  const traceRow = buildToolTraceRow(doc, toolTrace);
  if (traceRow) bubble.appendChild(traceRow);

  if (aiWarning) {
    const warn = doc.createElement('div');
    warn.className = 'chat-warning-note';
    warn.textContent = aiWarning;
    bubble.appendChild(warn);
  }

  const richBody = doc.createElement('div');
  richBody.className = 'chat-rich-body';
  renderMarkdownInto(richBody, answer);
  bubble.appendChild(richBody);

  if (focusLocation?.name && Number.isFinite(Number(focusLocation.lat)) && typeof onFocusLocation === 'function') {
    const flyBtn = doc.createElement('button');
    flyBtn.type = 'button';
    flyBtn.className = 'agent-map-action-btn';
    flyBtn.textContent = `🌍 Show ${focusLocation.name} on Globe / Map`;
    flyBtn.addEventListener('click', () => onFocusLocation(focusLocation));
    bubble.appendChild(flyBtn);
  }

  const citRow = doc.createElement('div');
  citRow.className = 'citations-row';
  if (appendCitationsInto(citRow, citations)) {
    bubble.appendChild(citRow);
  }
}

export async function consumeChatSse(res, handlers) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          handlers[currentEvent]?.(JSON.parse(jsonStr));
        } catch {
          // Ignore malformed keep-alive chunk
        }
      } else if (line.trim() === '') {
        currentEvent = 'message';
      }
    }
  }
}
