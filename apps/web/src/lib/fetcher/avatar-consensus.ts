import type { ExtractedAvatarModel } from './avatar-extractor';
import type {
  AgentVerification,
  PriorConsistencyFlag,
} from './verification-types';
import type { VerifiedAvatarModel, AvatarVerificationResult } from './avatar-verification-types';
import { shouldApprove } from './consensus';

export function buildAvatarConsensus(
  models: ExtractedAvatarModel[],
  agentResults: AgentVerification[],
  priorFlags: PriorConsistencyFlag[]
): AvatarVerificationResult {
  const approved: VerifiedAvatarModel[] = [];
  const flagged: VerifiedAvatarModel[] = [];
  const totalAgents = agentResults.length;
  const priorFlagsByModel = groupFlagsByModel(priorFlags);

  for (const model of models) {
    const { approvals, rejections } = countVotes(model.modelId, agentResults);
    const modelPriorFlags = priorFlagsByModel.get(model.modelId) ?? [];
    const hasPriceChangeFlag = modelPriorFlags.some((f) => f.type === 'price_change');
    const isApproved = shouldApprove(approvals, rejections, totalAgents, hasPriceChangeFlag);

    const verified: VerifiedAvatarModel = {
      ...model,
      verificationStatus: isApproved ? 'approved' : 'flagged',
      agentApprovals: approvals,
      agentRejections: rejections,
      priorFlags: modelPriorFlags,
    };

    if (isApproved) {
      approved.push(verified);
    } else {
      flagged.push(verified);
    }
  }

  return { approved, flagged, agentResults, priorFlags };
}

function countVotes(
  modelId: string,
  agentResults: AgentVerification[]
): { approvals: number; rejections: number } {
  let approvals = 0;
  let rejections = 0;

  for (const agent of agentResults) {
    const votes = agent.verdicts.filter((v) => v.modelId === modelId);
    if (!votes.length) continue;
    // A reviewer gets one vote. A conflicting response cannot approve a price.
    if (votes.every((v) => v.approved)) approvals++;
    else rejections++;
  }

  return { approvals, rejections };
}

function groupFlagsByModel(
  flags: PriorConsistencyFlag[]
): Map<string, PriorConsistencyFlag[]> {
  const map = new Map<string, PriorConsistencyFlag[]>();
  for (const flag of flags) {
    const existing = map.get(flag.modelId);
    if (existing) {
      existing.push(flag);
    } else {
      map.set(flag.modelId, [flag]);
    }
  }
  return map;
}
