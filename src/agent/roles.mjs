/** The roles an agent runs jobs as. */
export const ROLES = ['review', 'match', 'fix'];

/** The agent role a job's role runs as: both reviewers review, and a repair fixes. */
export const agentRoleOf = (role) => (role.startsWith('review') ? 'review' : role === 'repair' ? 'fix' : role);
