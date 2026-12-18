import { expect, it } from 'vitest';
import { buildAvatarConsensus } from './avatar-consensus';

const model = { modelId: 'speed', displayName: 'Speed', costPerMinute: 0.57 };
const review = (...votes: boolean[]) => ({
  agentProvider: 'provider',
  agentModel: 'reviewer',
  verdicts: votes.map((approved) => ({ modelId: model.modelId, approved })),
  usage: { inputTokens: 10, outputTokens: 5 },
});

it('counts a conflicting avatar review as one rejection in either order', () => {
  for (const conflict of [review(true, false), review(false, true)]) {
    const result = buildAvatarConsensus([model], [conflict, review(true, true), review()], []);
    expect(result.approved).toEqual([]);
    expect(result.flagged).toMatchObject([{ agentApprovals: 1, agentRejections: 1 }]);
  }
});

it('keeps duplicate approvals separate from a rejection for a different tier', () => {
  const agent = review(true, true);
  agent.verdicts.push({ modelId: 'other', approved: false });
  const result = buildAvatarConsensus([model], [agent, review(true), review(false)], []);
  expect(result.approved).toMatchObject([{ agentApprovals: 2, agentRejections: 1 }]);
});
