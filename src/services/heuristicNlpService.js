/**
 * Rule-based / Heuristic NLP Engine for Meeting Minutes (MOM)
 * 
 * Features:
 * - 0 MB disk space (zero model weights)
 * - 100% offline, zero network requests
 * - Instant execution (<5ms)
 * - Parses attendees, agenda, discussion points, decisions, action items (with owner mapping), and next steps
 */

const NON_NAME_WORDS = new Set([
  'today', 'tomorrow', 'yesterday', 'everyone', 'everybody', 'anyone', 'someone',
  'thanks', 'thank', 'sorry', 'here', 'there', 'where', 'when', 'what', 'which',
  'now', 'please', 'let', 'lets', 'also', 'well', 'just', 'good', 'morning', 'afternoon',
  'evening', 'so', 'we', 'they', 'you', 'yes', 'yeah', 'yep', 'no', 'nope', 'team',
  'all', 'both', 'none', 'first', 'second', 'third', 'last', 'next', 'then', 'finally',
  'meeting', 'call', 'sync', 'project', 'sprint', 'update', 'status', 'issue', 'bug',
  'feature', 'item', 'agenda', 'minutes', 'notes', 'action', 'decision', 'step', 'steps',
]);

const FILLER_PATTERNS = [
  /^(?:um|uh|er|ah|like|you know|so yeah|basically|actually|right|okay|ok)\b/gi,
  /\b(?:um|uh|er|ah)\b/gi,
];

function cleanSentence(str) {
  if (!str) return '';
  let s = str.trim();
  for (const pat of FILLER_PATTERNS) {
    s = s.replace(pat, ' ');
  }
  s = s.replace(/\s+/g, ' ').trim();
  // Capitalize first letter
  if (s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

function extractAttendees(lines) {
  const attendees = new Set();

  for (const line of lines) {
    // 1. Speaker prefixes: "Alice: ...", "[Alice] ..."
    const speakerMatch = line.match(/^(?:\[\d{2}:\d{2}\]\s*)?(?:\[([^\]]+)\]|([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*:)/);
    if (speakerMatch) {
      const candidate = (speakerMatch[1] || speakerMatch[2] || '').trim();
      if (candidate && !NON_NAME_WORDS.has(candidate.toLowerCase()) && !/^\d+$/.test(candidate)) {
        attendees.add(candidate);
      }
    }

    // 2. Greetings: "Hi Alice", "Welcome Bob", "Thanks Sarah"
    const greetingMatches = line.matchAll(/\b(?:hi|hello|welcome|thanks|thank you)\s+([A-Z][a-z]+)\b/gi);
    for (const gm of greetingMatches) {
      const name = gm[1].trim();
      if (!NON_NAME_WORDS.has(name.toLowerCase())) {
        attendees.add(name.charAt(0).toUpperCase() + name.slice(1).toLowerCase());
      }
    }

    // 3. Name assignments: "Alice will...", "Bob to check..."
    const assignMatches = line.matchAll(/\b([A-Z][a-z]+)\s+(?:will|shall|is going to|to|must|can)\s+/g);
    for (const am of assignMatches) {
      const name = am[1].trim();
      if (!NON_NAME_WORDS.has(name.toLowerCase()) && name.length >= 3) {
        attendees.add(name);
      }
    }
  }

  return Array.from(attendees);
}

function extractAgenda(lines, fallbackTitle) {
  const agendaItems = [];
  const agendaRegexes = [
    /\b(?:agenda(?:\s+is|\s+today|\s*:|\s+items?)?|today we will discuss|let's discuss|let's review|we are here to|we're here to|purpose of (?:this|the) meeting is to|focus is on)\s+(?:to\s+)?([^.!?]+)/i,
    /\b(?:first item|topic 1|item 1|primary goal)\s*[:\-]?\s*([^.!?]+)/i,
  ];

  for (const line of lines) {
    for (const regex of agendaRegexes) {
      const match = line.match(regex);
      if (match && match[1]) {
        const item = cleanSentence(match[1]);
        if (item.length > 5 && !agendaItems.includes(item)) {
          agendaItems.push(item);
        }
      }
    }
  }

  if (agendaItems.length === 0 && fallbackTitle && fallbackTitle !== 'Meeting') {
    agendaItems.push(`Discuss and review ${fallbackTitle}`);
  }

  return agendaItems;
}

function extractDecisions(lines) {
  const decisions = [];
  const decisionRegexes = [
    /\b(?:we\s+)?(?:decided|agreed|concluded|settled|resolved|approved|confirmed)\s+(?:that\s+|to\s+|on\s+)?([^.!?]+)/i,
    /\b(?:consensus is|final call is|decision is|the decision was)\s*[:\-]?\s*([^.!?]+)/i,
    /\b(?:we will go with|we're going with|let's go with)\s+([^.!?]+)/i,
  ];

  for (const line of lines) {
    for (const regex of decisionRegexes) {
      const match = line.match(regex);
      if (match && match[1]) {
        const d = cleanSentence(match[1]);
        if (d.length > 6 && !decisions.includes(d)) {
          decisions.push(d);
        }
      }
    }
  }

  return decisions;
}

function extractActionItems(lines, knownAttendees) {
  const actionItems = [];
  const seenTasks = new Set();

  for (const line of lines) {
    // 1. Explicit owner: "Alice will complete the design"
    const ownerAction = line.match(/\b([A-Z][a-z]+)\s+(?:will|shall|is going to|to|must|should)\s+([^.!?]+)/i);
    if (ownerAction) {
      const candidateName = ownerAction[1].trim();
      const rawTask = ownerAction[2].trim();
      if (!NON_NAME_WORDS.has(candidateName.toLowerCase()) && rawTask.length > 4) {
        const owner = candidateName.charAt(0).toUpperCase() + candidateName.slice(1).toLowerCase();
        const task = cleanSentence(rawTask);
        const key = `${owner}:${task.toLowerCase()}`;
        if (!seenTasks.has(key)) {
          seenTasks.add(key);
          actionItems.push({ task, owner });
          continue;
        }
      }
    }

    // 2. "I will prepare the report"
    const selfAction = line.match(/\bI will\s+([^.!?]+)/i);
    if (selfAction && selfAction[1]) {
      const task = cleanSentence(selfAction[1]);
      const key = `Speaker:${task.toLowerCase()}`;
      if (!seenTasks.has(key) && task.length > 4) {
        seenTasks.add(key);
        actionItems.push({ task, owner: 'Speaker / Owner' });
        continue;
      }
    }

    // 3. Imperative / Team tasks: "Please test the build", "Need to follow up with vendor"
    const imperative = line.match(/\b(?:action item|please|need to|make sure to|ensure|don't forget to|assigned to\s+([A-Z][a-z]+)?)\s*[:\-]?\s*([^.!?]+)/i);
    if (imperative) {
      const assigned = imperative[1] ? imperative[1].trim() : 'Team';
      const rawTask = (imperative[2] || imperative[0]).replace(/^(?:action item|please|need to|make sure to|ensure|don't forget to)\s*[:\-]?\s*/i, '').trim();
      const task = cleanSentence(rawTask);
      const owner = (!NON_NAME_WORDS.has(assigned.toLowerCase()) && assigned !== 'Team')
        ? assigned.charAt(0).toUpperCase() + assigned.slice(1).toLowerCase()
        : 'Team';
      const key = `${owner}:${task.toLowerCase()}`;
      if (!seenTasks.has(key) && task.length > 4) {
        seenTasks.add(key);
        actionItems.push({ task, owner });
      }
    }
  }

  return actionItems;
}

function extractNextSteps(lines) {
  const nextSteps = [];
  const nextStepRegexes = [
    /\b(?:next steps?|follow[- ]up|reconvene|next meeting|next sync|deadline|by next (?:week|month)|by tomorrow|by (?:monday|tuesday|wednesday|thursday|friday))\s*[:\s\-]+([^.!?]+)/i,
    /\b(?:schedule|set up)\s+(?:a\s+)?(?:follow[- ]up|sync|meeting|session)\s+([^.!?]+)/i,
  ];

  for (const line of lines) {
    for (const regex of nextStepRegexes) {
      const match = line.match(regex);
      if (match && match[1]) {
        const ns = cleanSentence(match[1]);
        if (ns.length > 5 && !nextSteps.includes(ns)) {
          nextSteps.push(ns);
        }
      }
    }
  }

  return nextSteps;
}

function extractDiscussionPoints(lines) {
  const points = [];
  const minLength = 20;

  for (const raw of lines) {
    const line = raw.replace(/^\[\d{2}:\d{2}\]\s*/, '').trim();
    if (line.length < minLength) continue;

    // Filter out common non-substantive lines
    if (/^(?:can you hear me|testing|hello everyone|good morning|thanks everyone|bye|thank you)\b/i.test(line)) {
      continue;
    }

    const cleaned = cleanSentence(line);
    if (cleaned.length >= minLength && !points.includes(cleaned)) {
      points.push(cleaned);
      if (points.length >= 8) break; // Keep top salient points
    }
  }

  if (points.length === 0 && lines.length > 0) {
    const combined = lines.map((l) => l.replace(/^\[\d{2}:\d{2}\]\s*/, '').trim()).filter(Boolean).join(' ');
    if (combined) {
      points.push(cleanSentence(combined.slice(0, 150) + (combined.length > 150 ? '...' : '')));
    }
  }

  return points;
}

function generateMomHeuristic(transcript, title = 'Meeting') {
  const cleanTx = (transcript || '').trim();
  if (!cleanTx || cleanTx === '[NO_SPEECH]') {
    return {
      title: title || 'Meeting',
      attendees: [],
      agenda: [],
      discussion_points: ['No spoken conversation detected in the recording.'],
      decisions: [],
      action_items: [],
      next_steps: [],
    };
  }

  // Split transcript into individual lines and sentences
  const rawLines = cleanTx
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lines = [];
  for (const raw of rawLines) {
    // Also split by period if there are multiple sentences on one line without timestamps
    const timestampMatch = raw.match(/^\[\d{2}:\d{2}\]\s*/);
    const prefix = timestampMatch ? timestampMatch[0] : '';
    const body = raw.slice(prefix.length);
    const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length > 1) {
      for (const s of sentences) {
        lines.push(`${prefix}${s}`);
      }
    } else {
      lines.push(raw);
    }
  }

  const attendees = extractAttendees(lines);
  const agenda = extractAgenda(lines, title);
  const decisions = extractDecisions(lines);
  const actionItems = extractActionItems(lines, attendees);
  const nextSteps = extractNextSteps(lines);
  const discussionPoints = extractDiscussionPoints(lines);

  return {
    title: title || 'Meeting',
    attendees,
    agenda: agenda.length > 0 ? agenda : [`Review discussion items for ${title}`],
    discussion_points: discussionPoints.length > 0 ? discussionPoints : ['Key discussion points discussed during session.'],
    decisions,
    action_items: actionItems,
    next_steps: nextSteps.length > 0 ? nextSteps : ['Follow up on assigned action items.'],
  };
}

module.exports = {
  generateMomHeuristic,
};
