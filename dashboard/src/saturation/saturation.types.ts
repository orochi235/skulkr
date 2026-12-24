/** One distinct defect in a saturation ledger, as `skulkr saturate ls --json` prints it. */
export interface SaturationDefect {
  readonly id: string;
  readonly claim: string;
  readonly where: string;
  readonly severity: string;
  /** How many occasions reported it, its parent's passes included for a part's carried defect. */
  readonly sightings: number;
  /** Of those, the parent's passes that saw it before the split (absent from older servers). */
  readonly inherited?: number;
  /** Seen in so many of its ledger's passes (`saturate.recurrent`) that it may one day go straight to fix. */
  readonly recurrent?: boolean;
  /** The occasions that reported it, by number. */
  readonly seenAt: readonly number[];
  readonly firstOccasion: number | null;
  /** The sources whose occasions reported it. */
  readonly sources: readonly string[];
  /** The models those occasions ran on, by source; a source is absent where none of its occasions recorded one, as none
   *  did before 2026-12-24. */
  readonly models?: Readonly<Record<string, readonly string[]>>;
  /** The source that found it outside any occasion, for a defect no occasion reported; else null. */
  readonly onlyBy: string | null;
  /** The area and id it was carried from, by a split or a carry (absent from older servers), and the pass of that
   *  area's ledger that first sighted it, where one did. */
  readonly carried?: { readonly area: string; readonly id: string; readonly firstSeen?: number };
  /** Its line in the project's defect registry, once its ledger has landed: the registry's id, its status (`open`,
   *  `fixed`, …), the commit that resolved it, and when it was resolved (that commit's date, else its ruling's; absent
   *  from older servers); null before. */
  readonly registry: { readonly id: string; readonly status: string; readonly sha: string | null; readonly date?: string | null } | null;
}

/** One pass of a ledger: what it found and cost, and the estimates and spend as they stood after it. */
export interface SaturationPass {
  readonly n: number;
  readonly source: string;
  /** The model it ran on; absent where it was not recorded. */
  readonly model?: string;
  readonly findings: number;
  readonly new: number;
  readonly distinct: number;
  readonly unseen: number | null;
  readonly nextNew: number | null;
  /** The new defects the next pass should find, as it stood after this pass. */
  readonly nextYield?: number | null;
  readonly costUsd: number;
  readonly spentUsd: number;
  readonly usdPerDefect: number | null;
  readonly nextUsd: number | null;
  readonly defectsPerKloc: number | null;
  readonly unseenPerKloc: number | null;
  readonly costPerKloc: number | null;
  readonly at: string | null;
}

/** One area's saturation ledger, summed up: its repeated blind reviews at one frozen commit and what they found. */
export interface SaturationLedger {
  /** The ledger's directory: its area, or `<area>.<commit>` for one set aside. */
  readonly id: string;
  readonly area: string;
  readonly commit: string;
  /** The commit its passes review now: `commit` until a landed fix or spot fix moves it; absent from an older snapshot. */
  readonly reviewAt?: string;
  /** When a commit on `main` last touched the ledger's files; null where none did, absent from an older snapshot. */
  readonly lastCommit?: string | null;
  readonly files: number;
  /** Its lines at the frozen commit, blanks and comments too, which the stop rule, the prices, and every per-kloc rate
   *  go by; null where they could not be counted. The page shows an area's size as `code` instead (`sizeOf`). */
  readonly lines: number | null;
  /** Its lines of code on `main`, blanks and comments left out; null for a ledger set aside or whose area is gone, absent
   *  from an older service. */
  readonly code?: number | null;
  readonly occasions: number;
  /** Its passes since a spot fix last changed its code, which the stop rule counts; none from an older service. */
  readonly own?: number;
  /** A part's passes carried from its parent's ledger, ahead of its own (absent from older servers). */
  readonly inheritedPasses?: number;
  /** When each of those passes ran, oldest first, or, where its donor had none of its own, those its donor inherited
   *  (absent where there are none, and from older servers). */
  readonly inheritedAt?: readonly string[];
  /** The area whose passes it carries: a part's parent, or the main donor a carry gave it a ledger from. */
  readonly carriedFrom?: string;
  /** Occasions by source. */
  readonly sources: Readonly<Record<string, number>>;
  readonly costUsd: number;
  readonly distinct: number;
  /** The defects its area's ledgers have had fixed, the ones set aside too, each once (`fixedEverIn`); none on a set-aside
   *  ledger, or from an older service. */
  readonly fixedEver?: number;
  /** Chao2's estimate of the defects the area holds, null under two occasions; `unseen` is it less `distinct`. */
  readonly total: number | null;
  readonly unseen: number | null;
  /** The chance the next occasion's finding is new: the share of its findings expected to be new, not the chance of any. */
  readonly nextNew: number | null;
  /** The new defects the next pass should find: `nextNew` times a pass's findings, calibrated; null under two occasions. */
  readonly nextYield?: number | null;
  /** What the next defect should cost (README "The price of the next defect"); null under two occasions or with none expected. */
  readonly nextUsd: number | null;
  /** The opening price, what a new defect cost over every delved area's first passes, in `priceBy`'s unit: what the
   *  queue prices an area at until it has two passes. */
  readonly openingUsd?: number | null;
  /** The per-defect limit a delve stops at: dollars, and where it is a multiple of the going rate, the multiple and rate. */
  readonly limit: { readonly usd: number; readonly times: number | null; readonly goingUsd: number | null; readonly text: string };
  /** The unit `nextUsd` and `limit` are in: dollars per defect, or per defect per thousand lines (`kloc`). */
  readonly priceBy?: 'defect' | 'kloc';
  /** The stop rule's other thresholds: the next-new chance and unseen defects per thousand lines a delve stops under,
   *  its most passes, the passes before which none stops it, how many gates must trip at once to stop it, next yield's threshold, and the gates switched off. Absent from a snapshot written before 2026-11-28. */
  readonly stops?: { readonly nextNew: number | null; readonly unseenPerKloc: number | null; readonly max: number | null; readonly minPasses?: number | null; readonly gates?: number;
    /** Next yield's and found share's thresholds, and the gates the tenant switched off (`unseen`, `new`, `price`,
     *  `yield`, `found`, `seen`); absent before 2026-12-11. */
    readonly nextYield?: number | null; readonly foundShare?: number | null; readonly off?: readonly string[] };
  /** Defects found, estimated unseen, and dollars spent, each per thousand lines; null without `lines`. */
  readonly defectsPerKloc: number | null;
  readonly unseenPerKloc: number | null;
  readonly usdPerKloc: number | null;
  /** Its passes in order. */
  readonly passes: readonly SaturationPass[];
  /** Why the stop rule holds, null while it does not. */
  readonly stopped: string | null;
  /** Why each stop gate would stop a delve as of its last pass, empty where none would; none from an older service. */
  readonly tripped?: readonly string[];
  /** When its last occasion was recorded. */
  readonly updated: string | null;
  readonly defects: readonly SaturationDefect[];
  /** What a live scour process holding the ledger is doing, null while none does. */
  readonly running: ScourLive | null;
  /** Where its defects stand in `skulkr scour fix`: the plan's batches and each defect's status; null without defects. */
  readonly fix?: FixShelf | null;
  /** What fixing its defects cost (its area's part of every fix run: fixers and repairs, not the fleet's gate), and per
   *  defect, finding (`costUsd`) over those found and fixing over those its own runs closed; none from an older service. */
  readonly cost?: { readonly fixUsd: number; readonly perFound: number | null; readonly perClosed: number | null };
  /** Each fix run that landed for this ledger, and the pass it landed after. */
  readonly fixLandings?: readonly { readonly run: number; readonly after: number }[];
  /** The landed runs on another area its carried defects took their fix status from. */
  readonly carriedLandings?: readonly number[];
  /** The experiment its job is part of (`skulkr scour experiment`), from pass `fromPass` on; null or none for none. */
  readonly experiment?: { readonly name: string; readonly kind: 'delve' | 'fix'; readonly fromPass: number | null; readonly at: string } | null;
  /** Each settled spot or hand fix: its defect, its verdict, and the pass it settled after (docs/scour.md "Spot fixes"). */
  readonly spotFixes?: readonly { readonly id: string; readonly verdict: string | null; readonly after: number }[];
  /** Each defect's state by id, as the server decides it (`src/defectState.mjs`; a set-aside ledger's from the fix runs
   *  and rulings on its own commit), and those summed, null for a set-aside ledger, whose defects count in no figure. */
  readonly states?: Readonly<Record<string, DefectState>> | null;
  readonly tally?: DefectTally | null;
}

/** Where a defect stands (`src/defectState.mjs`): `open` waits on a fixer, `fixing` is out in a live batch, `fixed` is
 *  fixed on a verified branch whose run has not landed, `landing` the same with its run landing, `closed` needs nothing
 *  more (`reason` saying what closed it), `question` waits on a person. */
export type DefectStateName = 'open' | 'fixing' | 'fixed' | 'landing' | 'closed' | 'question';

/** One defect's served state: its state, what closed it, the fix run whose word it stands on, and its tile's color. */
export interface DefectState {
  readonly state: DefectStateName;
  readonly reason: 'landed' | 'ruled fixed' | 'dismissed' | 'duplicate' | 'filed' | 'moved' | 'registry' | null;
  readonly run: number | null;
  readonly tile: ShelfStatus;
}

/** What a defect's tile is colored by: its fix status, its stage while its batch is out (`fixing` where none was
 *  read), `merging` once it is fixed on a verified branch whose run has not landed, `waiting` before any run has
 *  touched it, `stale` for a fixer's `not a defect (no longer applies)` no ruling stands over, `declined` for a
 *  registry line a fixer's `not fixed` closed. */
export type ShelfStatus = FixStatus | FixStage | 'waiting' | 'merging' | 'stale' | 'declined';

/** A ledger's headline counts (`heroCountsOf`), its served tally's: `open` what a fix run would take on (open and
 *  questions), one cause's symptoms counting once and `folded` the others of them, `unlanded` fixed on a branch not yet on `main`, and `closed` every closed one, by `closedBy` reason. */
export interface HeroCounts {
  readonly found: number;
  readonly open: number;
  readonly folded?: number;
  readonly questions: number;
  readonly fixing: number;
  readonly unlanded: number;
  readonly closed: number;
  readonly closedBy: Readonly<Record<string, number>>;
  readonly unseen: number | null;
}

/** Every ledger's defects, each counted once however many ledgers a split or carry copied it into (`defectTotalsOf`,
 *  `src/scourTotals.mjs`): those that stand `closed`. */
export interface DefectTotals {
  readonly closed: number;
  /** The open and unlanded ones, each in one bucket (`defectBucketsOf`); none from an older service. */
  readonly buckets?: DefectBuckets;
}

/** The header's buckets (`defectBucketsOf`, `src/scourTotals.mjs`): each defect not closed in exactly one, `open`
 *  counting one cause's symptoms once. */
export interface DefectBuckets {
  readonly untriaged: number;
  readonly questions: number;
  readonly open: number;
  readonly ejected: number;
  readonly fixing: number;
  readonly unlanded: number;
}

/** A ledger as the page's poll lists it (`listedLedgerOf`): its `counts` and its last fix run, and its defects, passes,
 *  fix shelf and states only while a live scour process holds it; the rest come from its own route when it is picked. */
export type ListedLedger = Omit<SaturationLedger, 'defects' | 'passes' | 'fix' | 'states'> & Partial<Pick<SaturationLedger, 'defects' | 'passes' | 'fix' | 'states'>> & {
  readonly counts: HeroCounts;
  readonly fixLastRun: FixShelf['lastRun'] | null;
};

/** What a fix run said of a defect, or that its batch is out now. */
export type FixStatus = 'fixing' | 'fixed' | 'not a defect' | 'question' | 'not fixed' | 'duplicate' | 'unread' | 'to fix' | 'symptom' | 'filed' | 'moved';

/** Where a defect being fixed stands in its batch's job (`src/scourFixStage.mjs`). */
export type FixStage = 'analyzing' | 'writing' | 'written' | 'checking' | 'repairing';

/** A defect's entry in a fix shelf: its status, the run that gave it, its branch once on one, and its stage while its
 *  batch is out. */
export interface FixStatusEntry {
  readonly status: FixStatus;
  /** The fix run that gave it; null for a flag on a defect no run has touched. */
  readonly run: number | null;
  /** Given by a spot fix round, `run` its number, rather than by a fix run (docs/scour.md "Spot fix rounds"). */
  readonly spot?: boolean;
  /** For a defect sent back to a fixer by a ruling or a flag, the fix run's verdict that overrides. */
  readonly verdict?: FixStatus | null;
  readonly branch: string | null;
  /** Whether its batch's verify passed; absent while the batch is out. */
  readonly verified?: boolean;
  /** Fixed in a batch no verify has reached yet, its run not finished. */
  readonly pending?: boolean;
  readonly stage?: FixStage;
  /** The defect a `duplicate` repeats, where its fixer named it. */
  readonly of?: string;
  /** For a `symptom`, the cause its ruling names, one fix for all its `ids`, itself among them; `why` says the cause. */
  readonly cause?: { readonly id: string; readonly ids: readonly string[] };
  /** The fixer's reason, for any verdict but `fixed`, where it gave one. */
  readonly why?: string;
  /** Fixed in the registry, outside skulkr's fix runs (`run` null), at `sha`. */
  readonly registry?: boolean;
  readonly sha?: string | null;
  /** Set by a ruling (`skulkr scour rule`) standing over the fix run's verdict: which, when, and where a filed one is tracked. */
  readonly ruled?: { readonly ruling: 'fix' | 'dismiss' | 'filed' | 'fixed'; readonly date: string; readonly in?: string };
}

/** A cause a `fix` ruling names (`causesIn`, `src/scourRulings.mjs`): one fix, `id` (`F252`), for its symptoms `ids`, and
 *  the ruling's directions `why`. */
export interface FixCause {
  readonly id: string;
  readonly ids: readonly string[];
  readonly why: string;
}

/** A ledger's fix plan, for the shelf: batches of defects in order, what goes to ask, and each touched defect's status. */
export interface FixShelf {
  /** Every cause the area's standing rulings name, its symptoms fixed or not; none where they name none, or from an
   *  older service. */
  readonly causes?: readonly FixCause[];
  /** The latest fix run (flush) on the area: its number, start, finish (null while it runs), and the defects its batches
   *  handed its fixers (none before its record); null before any. */
  readonly lastRun?: { readonly n: number; readonly started: string | null; readonly finished: string | null; readonly ids?: readonly string[] } | null;
  readonly batches: readonly { readonly n: number; readonly defects: readonly { readonly id: string; readonly size: string | null; readonly recurrent: boolean }[] }[];
  readonly ask: readonly string[];
  readonly statuses: Readonly<Record<string, FixStatusEntry>>;
}

/** One job a scour process has out: its occasion's key, its newest log's step, and that log's last line. */
export interface ScourJob {
  readonly key: string;
  /** When its pass or batch started: its job directory's making. */
  readonly started?: string;
  readonly step: string | null;
  readonly at: string | null;
  readonly line: string | null;
  /** Its log's last few `skulkr:` lines, oldest first, the commands it runs left out. */
  readonly recent?: readonly string[];
  readonly progress: { readonly done: number; readonly of: number } | null;
  /** When the account's usage limit holding the job resets, which it waits for; absent for a job none holds. */
  readonly limitedUntil?: string;
  /** A fix batch's commits so far of those its fixer is to make, from its `skulkr: commit N/M` lines (none, from its opening counter); absent before either. */
  readonly commits?: { readonly done: number; readonly of: number };
  /** A delve pass's findings so far: its reviewer's findings file once back, else its log's finding lines; absent with none. */
  readonly found?: number;
  /** A fix or repair job verifying its commits: the step it verifies, its step reading `verify`. */
  readonly of?: string;
  /** The fleet task its last line handed work to. */
  readonly fleet?: string | null;
  /** The fixer's own test and check tallies from its gate runs, as the runner counts them. */
  readonly tests?: Tally;
  readonly checks?: Tally;
}

/** Of `total`, how many ran and how many of those failed. */
export interface Tally { readonly done: number; readonly total: number; readonly failed?: number }

/** A live scour process on a ledger, as `skulkr scour ls --json` reads it from the ledger's directory. */
export interface ScourLive {
  readonly pid: number;
  readonly since: string;
  /** The Claude account its jobs run under, as its card's badge; null for the default account (none from an older service). */
  readonly account?: string | null;
  /** `delve`, `fix`, `fold` or `ingest`; null for a process that did not say. */
  readonly does: string | null;
  /** The occasion cap a delve runs to. */
  readonly max: number | null;
  /** A fix run's number, `59` for `scour59` (none from an older service, null for a delve). */
  readonly run?: number | null;
  /** A spot fix: one defect its delve found again and again (docs/scour.md "Spot fixes"); none from an older service. */
  readonly spot?: boolean;
  /** A guided fix run, its fixer a Claude Code session (docs/scour.md "Guided fix runs"); none from an older service. */
  readonly guided?: boolean;
  /** The stage of the landing it leads (`scour ls --json`'s `landings`), none while it leads none. */
  readonly landing?: ScourLanding['stage'];
  /** The repairs that landing waits on, none otherwise. */
  readonly landingRepairs?: ScourLanding['repairs'];
  /** A fix run's batches, each its plan number and the defects it sends (null for a delve, or a run from before them). */
  readonly batches?: readonly { readonly n: number; readonly ids: readonly string[]; /** A pooled batch's: the area whose log and job it runs through. */ readonly pool?: { readonly lead: string } }[] | null;
  /** A triage job's work: how many defects await a ruling and how many it reads for a shared cause, and which (none from an older service). */
  readonly triage?: { readonly awaiting: number; readonly unread: number; readonly ids?: { readonly awaiting: readonly string[]; readonly unread: readonly string[] } };
  /** A fix run's spend on its batches back so far; null for a delve, none from an older service. */
  readonly spentUsd?: number | null;
  /** Its kind is paused (`skulkr scour pause`): it holds once its current pass or batch ends (none from an older service). */
  readonly paused?: boolean;
  /** Holding now, before its next pass or batch (none from an older service). */
  readonly held?: boolean;
  readonly jobs: readonly ScourJob[];
  /** The last lines of its `scour.log`, each led by its ISO time. */
  readonly log: readonly string[];
}

/** One run in the Scour page's History (`scourHistory.mjs`): a delve, passes `from` to `to` on one ledger, with the
 *  defects it found first and why it stopped; or fix run `run`, with its defects and how many it fixed. `ended` is null
 *  for one still `running` or one that never finished; `derived` marks a delve read back from its ledger's pass times. */
/** The queues a cut splits (docs/scour.md "Queues"). */
export type QueueKind = 'delve' | 'fix' | 'split' | 'triage';

/** A delved parent waiting to split (`scour split ls`): its parts, the open defects they would carry, what holds it now
 *  (null when nothing does), and whether it is above the split queue's cut. */
export interface SplitQueueRow {
  readonly area: string;
  readonly parts: readonly string[];
  readonly open: number;
  readonly held: string | null;
  readonly run?: boolean;
}

/** An area waiting for the triage stage (`scour triage ls`): its defects awaiting a ruling, its queued defects unread
 *  for a shared cause, what holds it now (null when nothing does), and whether it is above the triage queue's cut. */
export interface TriageQueueRow {
  readonly area: string;
  readonly awaiting: number;
  readonly unread: number;
  readonly held: string | null;
  /** When the triage job holding it started, where one does; none from an older service. */
  readonly since?: string;
  readonly run?: boolean;
}

/** What a triage job put on the ask list for a person (`scour triage ls`'s "triage asks a person"): the area, the
 *  defects, why a person must decide them, and when it was asked. */
export interface TriageAsk {
  readonly area: string;
  readonly ids: readonly string[];
  readonly why: string;
  /** Why no rule of the project's instructions file settles it (none from an ask made before triage said so). */
  readonly unsettled?: string;
  readonly date: string;
}

/** A defect waiting on a person (`scour ls --json`'s `questions`, `src/scourQuestions.mjs`): why it waits (`question`, a
 *  fix run asked, `run` its number; `design-sized`, the plan set it aside; `registry`, its registry line says question;
 *  `asked`, only triage asked about it), the fixer's words where it gave any, and triage's ask where it made one. */
export interface ScourQuestion {
  readonly area: string;
  readonly id: string;
  readonly claim: string;
  readonly where: string;
  readonly kind: 'question' | 'design-sized' | 'registry' | 'asked';
  readonly run: number | null;
  readonly fixer: string | null;
  readonly ask: { readonly why: string; readonly date: string } | null;
}

/** What a split or a carry moved into one part: the files (all of a split's part's own; absent where not recorded),
 *  each one's lines (`fileLines`, at the cut, or at the donor's commit where read back), and each defect's id in the
 *  donor (`from`) and the part (`to`). */
export interface SplitMove {
  readonly to: string;
  readonly files?: readonly string[];
  readonly fileLines?: Readonly<Record<string, number>>;
  readonly defects: readonly { readonly from: string; readonly to: string }[];
}

/** An area's size in a split's or carry's `cause`. */
export interface SizedArea { readonly id: string; readonly files: number; readonly lines: number }

/** The rule that cut the areas: a rename, a parent's subarea target, or the partition's caps (`imports` groups a
 *  directory's files by what they import, `size` by path order). */
export type MoveRule =
  | { readonly by: 'rename' }
  | { readonly by: 'subareas'; readonly parent: string; readonly target: number | null; readonly tolerance: number }
  | { readonly by: 'imports' | 'size'; readonly maxFiles: number; readonly maxLines?: number; readonly tolerance: number };

/** Why a split or carry moved what it moved (`src/scourMoveWhy.mjs`): the commit the areas were cut at, the rule, the
 *  commits that changed the files since the donor's ledger (`listed`, the newest), and the areas that traded files
 *  with the donor's before and after, with the files that exist at only one of the two commits. */
export interface MoveWhy {
  readonly at: string;
  readonly rule: MoveRule;
  readonly commits: number;
  readonly listed: readonly { readonly sha: string; readonly subject: string }[];
  readonly before: readonly SizedArea[];
  readonly after: readonly SizedArea[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
  /** Worked out afterward for a line recorded without it, the cut taken as `main`'s tip at the line's time. */
  readonly derived?: boolean;
}

export interface ScourHistoryRow {
  /** `spot`: a spot fix round (docs/scour.md "Spot fix rounds"), fixed by hand across `areas`. */
  readonly kind: 'delve' | 'fix' | 'split' | 'spot' | 'triage';
  /** A split's parts, or the areas a carry (`moved`) moved files into. */
  readonly parts?: readonly string[];
  /** A carry: files of `area` that another area holds now, moved there with their defects; else a split of a parent. */
  readonly moved?: boolean;
  /** A split's or carry's commit: the parent's or donor's ledger's. */
  readonly commit?: string;
  /** A split's or carry's moves, one per part; `movesDerived` where read back from the ledgers rather than recorded. */
  readonly moves?: readonly SplitMove[];
  readonly movesDerived?: boolean;
  /** What started a split or carry: the delve cut, an area's first ledger, a command. */
  readonly by?: string;
  /** Why it moved what it did; a delve's `why` is its stop reason. */
  readonly cause?: MoveWhy;
  /** Whether the parent or donor gave up its ledger, set aside; absent where an old line cannot tell. */
  readonly retired?: boolean;
  /** A fix run that was a spot fix (docs/scour.md "Spot fixes"). */
  readonly spot?: boolean;
  /** A guided fix run (docs/scour.md "Guided fix runs"); none from an older service. */
  readonly guided?: boolean;
  /** A spot fix round's number and the areas its defects are in. */
  readonly round?: number;
  readonly areas?: readonly string[];
  readonly ledger: string | null;
  /** None on a fix run's row, which names its `areas`. */
  readonly area?: string | null;
  readonly started: string | null;
  readonly ended: string | null;
  /** Null for a spot fix round, which the fixing session pays for. */
  readonly usd: number | null;
  readonly running?: boolean;
  readonly from?: number;
  readonly to?: number;
  readonly found?: number;
  readonly sources?: readonly string[];
  readonly why?: string | null;
  /** A delve that stopped for a spot fix: the defect it found `saturate.stopSeen` times. */
  readonly spotDefect?: string;
  readonly derived?: boolean;
  readonly run?: number;
  readonly batches?: number;
  readonly defects?: number;
  /** A triage job's (`kind` `triage`): its rulings, those by kind, the defects it marked read and put on the ask list. */
  readonly rulings?: number;
  readonly fix?: number;
  readonly dismiss?: number;
  /** Pointed at an entry the project's to-do file already holds. */
  readonly filed?: number;
  readonly read?: number;
  readonly ask?: number;
  /** What came of its questions and the rest (`triageOutcomesOf`): `symptoms` sent to one fix of a shared cause, of
   *  `causes`; questions `answered` and `forwarded` to a person; new ones `raised`. None on a row from before 2026-12-22. */
  readonly symptoms?: number;
  readonly causes?: number;
  readonly answered?: number;
  readonly forwarded?: number;
  readonly raised?: number;
  /** Handed to it but given no answer, and why it recorded nothing, where it did. */
  readonly left?: number;
  readonly failed?: string;
  /** A spot fix round's fixed defects; a fix run's row has its `tally` instead. */
  readonly fixed?: number;
  /** Where a fix run's defects stand now, from the server's defect states, and that as text (`5 closed, 8 fixed of 13`). */
  readonly tally?: DefectTally;
  readonly result?: string;
  /** A fix run over several areas: each area's share of its defects, as `tally` and `result` give the whole, and of what
   *  it spent, as `usd` does. */
  readonly byArea?: Readonly<Record<string, { readonly tally: DefectTally; readonly result: string; readonly usd?: number | null; readonly retaken?: Retaken }>>;
  /** Which of a fix run's defects later runs took up again; none, or from an older service, absent. */
  readonly retaken?: Retaken;
}

/** Of a fix run's defects, those a later run took up again, by the next run that did: how many, and how many of them the
 *  run's own tally counts closed (the server's `retakenOf`). */
export type Retaken = Readonly<Record<string, { readonly defects: number; readonly closed: number }>>;

/** How many defects stand in each state (the server's `tallyOf`, or for a fix run `heldTallyOf`), of the closed, how
 *  many by each reason, and on a fix run's, `later`, those a later run's word settled since. */
export interface DefectTally {
  readonly open: number;
  readonly fixing: number;
  readonly fixed: number;
  readonly landing: number;
  readonly closed: number;
  readonly question: number;
  readonly later?: number;
  /** Of `open`, how many are symptoms counted under another of the same cause (`foldedIn`, `src/defectState.mjs`). */
  readonly folded?: number;
  readonly closedBy: Readonly<Record<string, number>>;
}

/** A subarea of scour's (`skulkr scour ls --json`'s `subareas`): its id, the partition area it was cut from, and its file count. */
export interface ScourSubarea {
  readonly id: string;
  readonly parent: string;
  readonly files: number;
}

/** One row of the fix queue (`skulkr scour queue ls`): an area a live fix run holds (`running`, `done` of its `batches`),
 *  or one waiting, with its defects no fix run has settled (`open`) and the batches triage makes of them. */
export interface FixQueueRow {
  readonly area: string;
  readonly running: boolean;
  /** Its open defects the triage stage has still to read for a shared cause (`scour triage ls`'s unread; those awaiting a
   *  ruling count as its questions); none from an older service. */
  readonly untriaged?: number;
  /** A spot fix (docs/scour.md "Spot fixes"): live, its `fixing` captioned `spot-fixing`, or queued, the one the drain
   *  will spot-fix; none from an older service. */
  readonly spot?: boolean;
  /** A guided fix run (docs/scour.md "Guided fix runs"), its fixer a Claude Code session.
   *  None from an older service. */
  readonly guided?: boolean;
  /** A queued spot row's defect, the one its delve paused for; none from an older service. */
  readonly spotDefect?: string;
  /** Queued above the cut: the fix drain runs it (docs/scour.md "Fix queue"); none from an older service. */
  readonly run?: boolean;
  readonly done: number;
  readonly batches: number | null;
  /** A live row's area's open defects and batches, as a queued row's `open` and `batches` count them (a live row's own
   *  are its run's); none from an older service. */
  readonly areaOpen?: number | null;
  readonly areaBatches?: number | null;
  readonly open: number | null;
  /** A running row's batch: `fixing`, `verifying`, `repairing` or `starting`, and that step's count; `landing` once
   *  every batch is back. */
  readonly phase?: string;
  readonly progress?: { readonly done: number; readonly of: number } | null;
  /** A running row's defects worked through across every batch of its run (none from an older service). */
  readonly defects?: { readonly done: number; readonly of: number } | null;
  /** Its area's defects by state, as the server tallies them, and of `open`, those waiting on a person. */
  readonly tally?: DefectTally;
  readonly questions?: number;
}

/** A repair a landing waits on (`ScourLanding['repairs']`). */
export interface ScourRepair {
  readonly kind: 'conflict' | 'capstone' | 'reland';
  readonly area: string;
  readonly phase: 'repairing' | 'verifying';
  readonly now: string | null;
}

/** A landing batch a live fix run leads (`scour ls --json`'s `landings`): its `stage` and newest landing `line`, when it
 *  reached its landing, its `batch/<date>-scour<N>` branch once recorded, and each branch it merges (`commits` null
 *  until its `land:` line). */
export interface ScourLanding {
  readonly area: string;
  readonly run: number | null;
  readonly pid: number;
  readonly stage: 'verifying' | 'boarding' | 'waiting' | 'combining' | 'preflight' | 'gate' | 'merging' | 'repairing';
  /** The repairs it waits on, newest first: a conflict repair while combining, capstone repairs while repairing, each
   *  with its area, its step, and its log's newest `skulkr:` line; none from an older service. */
  readonly repairs?: readonly ScourRepair[];
  readonly line: string;
  readonly since: string;
  /** When its log last gained a line, and its newest lines; none before its first landing line or from an older service. */
  readonly at?: string;
  readonly steps?: readonly { readonly at: string; readonly text: string }[];
  readonly batch: string | null;
  /** Each branch it lands; `out`, what its capstone did to it, once a line says (none from an older service). */
  readonly lanes: readonly { readonly area: string | null; readonly branch: string; readonly run?: number; readonly commits: number | null; readonly out?: 'left out' | 'repaired' | null }[];
}

/** Who holds a scour area's lock: a Claude Code or Codex `session` when it names one, else its `pid`. */
export interface LockHolder {
  readonly pid: number | null;
  readonly session: string | null;
  readonly configDir: string | null;
  readonly since: string | null;
}

/** A guided fix run `main` does not hold yet (`scour ls --json`'s `guided.runs`, `skulkr scour drive ls`): `alive`,
 *  whether `holder`, the area's lock, still runs; `landing`, the report of a landing that ended without its branch;
 *  `with`, a guided group's other areas (absent for a run of one area). */
export interface GuidedRun {
  readonly run: number;
  readonly area: string;
  readonly branch: string | null;
  readonly state: 'fixing' | 'landing' | 'not landed' | 'left out' | 'orphaned' | 'landed, unrecorded';
  readonly holder: LockHolder | null;
  readonly alive: boolean;
  readonly landing: string | null;
  readonly since: string;
  readonly with?: readonly string[];
}

/** An area lock whose holder is dead (`scour ls --json`'s `guided.stale`); `run`, the fix run it held, if one. */
export interface StaleLock {
  readonly area: string;
  readonly does: string | null;
  readonly run: number | null;
  readonly holder: LockHolder | null;
}

/** `scour ls --json`'s `guided`. */
export interface GuidedList {
  readonly runs: readonly GuidedRun[];
  readonly stale: readonly StaleLock[];
}

/** An area's fix branch waiting to land (`scour ls --json`'s `waiting`): `ready` when its run was told `--ready`, else
 *  its landing failed or stopped; `at`, when that run finished. */
export interface WaitingBranch {
  readonly area: string;
  readonly branch: string;
  readonly run: number;
  readonly commits: number;
  readonly fixed: number;
  readonly ready: boolean;
  readonly at: string | null;
}

/** A batch of the fix queue's defects fixed by hand (docs/scour.md "Spot fix rounds"): its number, where it stands, when it
 *  started (null where none was seen), its last fix and its landing, ISO, and how many defects it fixed. */
export interface HandFixBatch {
  readonly n: number;
  readonly phase: 'fixing' | 'landing' | 'landed';
  readonly start: string | null;
  /** The Claude account of the skulkr process that first saw the batch's branch, as its badge; null where none was kept. */
  readonly account?: string | null;
  readonly fixedAt: string | null;
  readonly landedAt: string | null;
  readonly fixed: number;
  /** How many fixes an unlanded batch holds (`withBatchSizes`): the config's cap, or fewer where fewer blocking defects
   *  are in play; null with no cap, absent on a landed batch or from an older service. */
  readonly size?: number | null;
  /** Each defect fixed, by its commit's `Defect:` line; absent from an older service. */
  readonly defects?: readonly { readonly area: string; readonly id: string; readonly sha: string; readonly at: string; readonly subject?: string }[];
}

/** The hand-fix batches, oldest first, and the fixes a batch holds (`per`, null for no cap). */
export interface HandFixes {
  readonly per: number | null;
  readonly batches: readonly HandFixBatch[];
}

/** A defect whose fix a landing ejected (`scour ls --json`'s `ejected`, docs/scour.md "Ejecting"), still open: its fix
 *  commit was reverted on its branch because the gate's failures `keys` were laid at it. */
export interface EjectedDefect {
  readonly area: string;
  readonly id: string;
  readonly at: string;
  readonly sha: string;
  readonly keys: readonly string[];
}

/** The areas `skulkr scour bump` put at the head of each queue, newest first (docs/scour.md "Bumps"). */
export interface QueueBumps {
  readonly delve: readonly string[];
  readonly fix: readonly string[];
  /** Each queue's bumps a drag made only to keep rows above the row it moved: ranked, but drawn with no bolt. */
  readonly kept?: { readonly delve: readonly string[]; readonly fix: readonly string[] };
}
