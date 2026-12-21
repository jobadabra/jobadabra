// A fake model for tests about other rules: the second reading of a knockout answer (src/knockout-check.js, its own test) agrees, naming the longest saved line; every other ask goes to `create`.
export const agreeing = (create) => ({ messages: { create: async (request, ...rest) => {
  if (!request.output_config?.format?.schema?.properties?.verdicts?.items?.properties?.says) return create(request, ...rest);
  const { saved, answers } = JSON.parse(request.messages[0].content), line = [...saved].sort((a, b) => b.length - a.length)[0] || '';
  return { stop_reason: 'end_turn', usage: { billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({ verdicts: answers.map(({ id }) => ({ id, line, place: 'named', says: 'agrees' })) }) }] };
} } });
