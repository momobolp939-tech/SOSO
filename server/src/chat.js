import { complete, streamComplete } from './brain/index.js';
import { CHAT_SYSTEM, MEMORY_CONTEXT } from './brain/prompts.js';
import { addChat } from './db.js';
import { buildContext, recentChats, getOverview } from './memory.js';
import { buildIdentityContext, greeting, introduction } from './profile.js';
import { parseCommands, powerState, ideasEnabled } from './commands.js';
import { openUrl } from './knowledge.js';
import { learnFromConversation } from './learn.js';

/**
 * Assemble the brain request for a message: identity, recent transcript and
 * the memory context Soso has already filed away.
 */
async function buildChatRequest(text) {
  const question = String(text || '').trim();
  if (!question) throw new Error('Say something first');

  const context = await buildContext({ query: question, limit: 6 });
  const history = recentChats(6)
    .reverse()
    .filter((c) => c.content && c.content.length < 1200)
    .map((c) => ({ role: c.role, content: c.content }));

  const identity = buildIdentityContext();
  const system = [identity, context ? MEMORY_CONTEXT.replace('{context}', context) : '']
    .filter(Boolean)
    .join('\n\n');

  return {
    question,
    context,
    system: `${CHAT_SYSTEM}\n\n${system}`,
    messages: [...history, { role: 'user', content: question }],
  };
}

/**
 * Talk to Soso. Memory context is injected so he answers from what he already
 * knows instead of starting from zero every time.
 */
export async function chat({ text, mode = 'text' }) {
  const request = await buildChatRequest(text);

  // Log the operator's message first so the transcript survives a brain failure.
  addChat('user', request.question, mode);

  const { text: reply, provider, failures, toolCalls } = await complete({
    system: request.system,
    messages: request.messages,
    maxTokens: 1200,
    budgetMs: 50_000,
    tools: true,
  });

  addChat('assistant', reply || '(no reply)', mode);

  // What he said is worth learning from — but never hold the answer up for it.
  if (mode === 'voice' && reply) {
    void learnFromConversation(request.question, reply);
  }

  return { reply: reply || '', provider, failures, toolCalls, context: request.context, mode };
}

/**
 * Same as `chat`, but the reply arrives token by token so the operator can
 * read it while Soso is still thinking.
 */
export async function chatStream({ text, mode = 'text', onDelta }) {
  const request = await buildChatRequest(text);

  addChat('user', request.question, mode);

  const { text: reply, provider, failures } = await streamComplete(
    {
      system: request.system,
      messages: request.messages,
      maxTokens: 1200,
      budgetMs: 50_000,
    },
    onDelta,
  );

  addChat('assistant', reply || '(no reply)', mode);

  if (mode === 'voice' && reply) {
    void learnFromConversation(request.question, reply);
  }

  return { reply: reply || '', provider, failures, mode };
}

/**
 * A memory briefing — what Soso believes he knows, in plain language.
 */
export function memoryBriefing() {
  const overview = getOverview();
  const subjects = overview.subjects
    .slice(0, 12)
    .map((s) => `- ${s.subject}: ${s.items.map((i) => `${i.predicate} ${i.object}`).join('; ')}`);

  return {
    reply: [
      'Here is everything I hold, master.',
      '',
      `I know ${overview.totals.facts} facts about ${overview.totals.observations} things I have seen, across ${overview.subjects.length} subjects.`,
      overview.ideas.length ? `I have filed ${overview.ideas.length} income ideas.` : '',
      '',
      subjects.length ? 'WHAT I KNOW:' : 'I have not learned much yet — show me something.',
      ...subjects,
      overview.topics.length
        ? ''
        : '',
      overview.topics.length
        ? `WHAT I HAVE SEEN MOST: ${overview.topics
            .slice(0, 6)
            .map((t) => `${t.topic} (${t.count})`)
            .join(', ')}.`
        : '',
    ]
      .filter((line) => line !== undefined)
      .join('\n'),
    overview,
  };
}

/**
 * Handle an operator message end to end: run any commands, then answer.
 *
 * Commands are matched before the brain is called so that "stop generating
 * ideas" takes effect instantly.
 */
export async function handleMessage({ text, mode = 'text', onDelta }) {
  const commands = parseCommands(text);
  const results = [];

  /* --- commands that need no brain --- */
  for (const command of commands) {
    switch (command.type) {
      case 'greeting': {
        const reply = greeting();
        addChat('user', text, mode);
        addChat('assistant', reply, mode);
        if (onDelta) onDelta(reply);
        return { reply, provider: 'profile', commands, handled: true };
      }
      case 'introduce': {
        const reply = introduction();
        addChat('user', text, mode);
        addChat('assistant', reply, mode);
        if (onDelta) onDelta(reply);
        return { reply, provider: 'profile', commands, handled: true };
      }
      case 'memory_overview': {
        const brief = memoryBriefing();
        addChat('user', text, mode);
        addChat('assistant', brief.reply, mode);
        if (onDelta) onDelta(brief.reply);
        return { reply: brief.reply, provider: 'memory', overview: brief.overview, commands, handled: true };
      }
      case 'open_url': {
        addChat('user', text, mode);
        const link = await openUrl(command.value, { notify: false });
        const reply = [
          `I went and read it: ${link.title || link.url}`,
          '',
          link.summary,
          '',
          link.keyPoints.length ? 'WHAT MATTERS:' : '',
          ...link.keyPoints.map((point) => `• ${point}`),
          link.whatHeMightNotGet.length ? '' : '',
          link.whatHeMightNotGet.length
            ? `THE PART EASY TO MISS:\n${link.whatHeMightNotGet.join('\n')}`
            : '',
          link.opportunities.length ? '' : '',
          link.opportunities.length ? `WHERE THE MONEY COULD BE:` : '',
          ...link.opportunities.map((o) => `• ${o}`),
          '',
          link.questionsForNaheem.length ? 'I want to know what you think:' : '',
          ...link.questionsForNaheem.map((q) => `• ${q}`),
        ]
          .filter((line) => line !== undefined)
          .join('\n')
          .trim();

        addChat('assistant', reply, mode);
        if (onDelta) onDelta(reply);
        return { reply, provider: 'knowledge', commands, handled: true, link };
      }
      default:
        break;
    }
  }

  /* --- everything else goes through the brain --- */
  let streamed;
  try {
    streamed = onDelta ? await chatStream({ text, mode, onDelta }) : await chat({ text, mode });
  } catch (err) {
    // Log the error for debugging
    console.error('[handleMessage] Brain error:', err);
    
    // Provide user-friendly error message based on error type
    const errorMsg = err?.message || String(err);
    let userReply = 'Something went wrong. ';
    
    if (/quota|budget|429/i.test(errorMsg)) {
      userReply = 'My daily brain budget is exhausted. I\'ll be back to full capacity tomorrow.';
    } else if (/timeout|timed out|abort/i.test(errorMsg)) {
      userReply = 'The brain took too long to respond. Let me try a different approach.';
    } else if (/no brain|no provider|unavailable/i.test(errorMsg)) {
      userReply = 'I\'m having trouble connecting to my brain right now. Please try again in a moment.';
    } else {
      userReply = `Error: ${errorMsg.slice(0, 200)}`;
    }
    
    addChat('user', text, mode);
    addChat('assistant', userReply, mode);
    if (onDelta) onDelta(userReply);
    
    return { 
      reply: userReply, 
      provider: 'error', 
      failures: [{ label: 'brain', error: errorMsg }], 
      commands, 
      handled: false,
      power: powerState(),
      ideasEnabled: ideasEnabled(),
    };
  }

  return {
    ...streamed,
    commands,
    handled: false,
    power: powerState(),
    ideasEnabled: ideasEnabled(),
  };
}
