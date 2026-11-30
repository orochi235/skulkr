import s from './AccountBadge.module.css';

/** The Claude account a live run's jobs run under (`ScourLive.account`), as a small outlined chip; nothing for none. */
export function AccountBadge({ account }: { account?: string | null }) {
  if (!account) return null;
  return <span className={s.badge} title={`Claude account: ${account}`}>{account}</span>;
}
