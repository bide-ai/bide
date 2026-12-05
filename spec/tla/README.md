# Formal models

TLA+ models of bide's coordination protocols, written in PlusCal and checked with the TLC model
checker. The plan and the reasoning behind it are in the design note
[formal models of the coordination protocols](../../docs/design/formal-models.md);
this directory holds models 1 (the claim protocol), 1b (the approval gate), 2 (the bide protocol's claim rules), 7 (flow semantics), 8 (spend accounting), 9 (the tool-call state machine), 10 (the run lifecycle and recovery), 11 (delegation, sub-run authority and saga trees) and 12 (sessions) of that plan, a design model: 13 (probes for unknown outcomes); model 14 (notifications), which checks the shipped notifier; model 15 (approver identity: the counting, status, time and gate rules of the certificate-bound approver design) model 16 (the kill switch: the stop, the lift and the change of mode, and a call's read of them) and model 17 (the cap ledger: dense insert-once slots, the intent and the window, release and reconcile).

What a model check establishes, stated narrowly: within the bounds a configuration states (drivers,
processes, faults, attempt numbers), TLC explores every interleaving of the modelled rules and every
placement of the faults, and checks each property in every reachable state. Nothing is proven
beyond the bounds. The model states the protocol's rules; it does not read the Go code. The map
below says which Go function each model step abstracts. Its meaning is checked by review, until
trace validation (milestone M3 of the plan) lands; its names are checked by a tool, and a change to
the code it names must change the model or say why not (see
[Keeping the code and the models in step](#keeping-the-code-and-the-models-in-step)).

## Running it

```sh
spec/tla/check.sh                 # translation check, then every ci, regress and finding config
spec/tla/check.sh nightly         # the larger configs the nightly job runs
spec/tla/check.sh run spec/tla/claims/step-same.cfg
spec/tla/check.sh translate       # re-translate the PlusCal after editing it
spec/tla/check.sh self-test       # prove a stale translation and a wrong jar checksum both fail
spec/tla/check.sh list ci regress # the configs of the groups, one per line (no Java needed)
spec/tla/check.sh apalache        # the Apalache checks (see Apalache below)
```

The script needs Java 11 or later (`JAVA_HOME` or `java` on `PATH`), `curl`, and `sha256sum` or
`shasum`. It downloads the TLA+ tools pinned in [tools.lock](tools.lock) (`tla2tools.jar` from the
v1.7.4 release) into `~/.cache/bide-tla` (or `$BIDE_TLA_CACHE`) and refuses a jar whose SHA-256
differs from the lock file. `TLC_WORKERS` sets TLC's worker count (default `auto`),
`TLC_JOBS=<n>` runs n configurations at a time, one TLC worker and a 2 GB heap each (default 1:
one at a time, `TLC_WORKERS` workers), `TLC_MODELS="claims toolcall"` limits a group to those
model directories, `TLC_DIRS="claims claims/limits"` limits it to those configuration directories
(a model's directory, or its `regress`, `findings` or `limits` directory; CI's shards),
`TLC_JAVA_OPTS` adds JVM options, and `TLC_KEEP_OUTPUT=<dir>` keeps each run's
full TLC output (counterexample traces included). Each concurrent run has its own TLC metadir and
`java.io.tmpdir` under the script's work directory, so runs never share TLC state.

The PlusCal algorithm and its TLA+ translation live in one file, between the
`BEGIN TRANSLATION` and `END TRANSLATION` markers. CI translates a copy and fails if the committed
translation differs, so a PlusCal edit cannot merge without its translation.

Each configuration declares its group and its expected result in two comment lines:

```text
\* GROUP: ci | nightly | regress | finding | limit
\* EXPECT: pass | invariant <Name> | liveness | action <Name>
```

A `pass` configuration must finish with no error, and is then run a second time with the single
invariant `EffectNotReachable`, which TLC must report violated: a model in which the effect can never
fire would satisfy every safety property, so this vacuity check is part of every passing run. An
`invariant <Name>` configuration must stop with exactly that invariant violated (TLC exit status
12), a `liveness` configuration with a temporal property violated (exit status 13), and an
`action <Name>` configuration with that action property violated (exit status 13); anything else
fails the check.

Two optional lines let a configuration check a module other than its directory's MC module:
`\* SPEC: <Module>.tla` names a module in the model's directory, and `\* LIBRARY: <model> ...`
names other model directories whose modules it extends or instantiates (TLC finds them through
`TLA-Library`). Model 14's composition with model 10 (`notify/NotifyLifecycle.tla`, which
extends `lifecycle/LifecycleMC.tla`) is the one user.

## In CI

The workflow `.github/workflows/models.yml` has a plan job, **Models (plan)**, the shard jobs
(**Models (claims)** and the like), the required **Models** job, and **Models (nightly)**. On every
pull request, in the merge queue and on pushes to main they run the self-test, the translation
check, and every `ci`, `regress`, `finding` and `limit` configuration, four at a time (`TLC_JOBS=4`,
one TLC worker each, on the 4-vCPU runner). The configurations run in twelve parallel shard jobs, each
a set of configuration directories (`MODEL_SHARDS` in the workflow, passed as `TLC_DIRS`), and the
**Models** job, the required check, fails unless every shard succeeded. A plan job fails first
unless every `ci`, `regress`, `finding` and `limit` configuration is in exactly one shard
(`.github/scripts/shards.sh check-models`, which takes each shard's configurations from `check.sh
list`), so a new model or a new `regress`, `findings` or `limits` directory is assigned to a shard
in the same pull request. On a pull request it checks only the models whose directory under
`spec/tla/` the pull request changes, the models whose configurations name a changed model in a
`LIBRARY` line (a change to model 10 re-checks model 14), and every model when it changes `check.sh`, `tools.lock`,
`.github/scripts/shards.sh` or `models.yml`; a changed directory under `spec/tla/` that is not a
model with a `ci` configuration, or a changed model no shard holds, fails the plan job; with none of
those, the job reports success after printing that no model changed, so it can be a required check
without costing every other change several minutes. This loses no check: TLC reads only the model's
own directory, the directories its `LIBRARY` lines name, the pinned tools and `check.sh`, so an unchanged model gives the result it gave on
main, and a change to the Go code a model describes must change the model or carry a
`Protocol-Impact` override (the path rule below, in the Lint job). The merge queue and main always
run every model, and so does any doubt (a failed diff, an unexpected event). **Models (nightly, MODEL)**
runs the `nightly` configurations of each model but the caps model (17), one job per model (the notify model: one per configuration; the single job that ran them all one after another passed its 240 minute timeout and was cancelled), on a schedule and on demand (`workflow_dispatch`); the caps model's nightly configurations run in five parallel jobs, **Models (nightly, caps SHARD)**, by the `CAPS_NIGHTLY` list in `models.yml` (the job fails unless it lists each caps nightly configuration exactly once), because the largest takes about an hour at one TLC worker The Go
counterpart, the full-bound fault-schedule explorations of the claim protocol and of flow lowering
(`BIDE_EXPLORE=1`), runs nightly in `.github/workflows/explore.yml`; see
[verification](../../docs/testing/verification.md).

## Apalache

[Apalache](https://github.com/apalache-mc/apalache) is a second model checker for the same models.
TLC enumerates states one by one; Apalache translates a model's states and steps into SMT formulas
and lets a solver (Z3) search them. That gives two kinds of check TLC cannot make:

- **A bounded symbolic check** (`apalache-mc check --length=N`): every behavior of up to N steps,
  with the constants a configuration leaves open (which process each driver runs in, the kind of
  call, whether errored writes may commit late, which drivers hold the lease) chosen by the solver,
  so one check covers what TLC needs one configuration each for. Its bound is the number of steps,
  not the number of states, so it reaches larger parameters but shorter behaviors than TLC.
- **An inductive invariant**: a state predicate `IndInv` such that `Init` implies it, every step
  from any state satisfying it leads to a state satisfying it, and it implies the property. Each
  of the three is one Apalache query of at most one step, and together they prove the property in
  every reachable state, at any depth. TLC's result says nothing beyond its bounds; an inductive
  result has no depth bound and no bound on the fault counters, though the attempts and claim ids
  the check fixes still bound how many claims a run can make (see below).

```sh
spec/tla/check.sh apalache                    # every model's Apalache checks
spec/tla/check.sh apalache claims             # one model's
spec/tla/check.sh apalache spec/tla/claims/apalache/inductive-2x2x1.cfg
```

Apalache needs Java 17 or later. The script downloads the release archive pinned in
[tools.lock](tools.lock) (`apalache-0.62.2.tgz`, about 190 MB) into the tool cache (or
`$BIDE_APALACHE_CACHE`), refuses it if its SHA-256 differs, and unpacks a fresh copy into its work
directory for each run, so only verified bytes run. Apalache's output directory and its JVM
temporary directory live under that work directory too, and are removed on exit, on failure and on
interrupt. `APALACHE_JAVA_OPTS` replaces the JVM options (default `-Xmx8g`), and
`APALACHE_KEEP_OUTPUT=<dir>` keeps each check's output and counterexample. While a check runs, the
script prints a progress line every `APALACHE_PROGRESS` seconds (default 300, 0 for none): the step,
the transition and how many there are, how many were enabled or disabled so far, and the
invariant conjunct being checked, read from Apalache's detailed log; it is output only, and no
result depends on it. Neither TLC check needs
Apalache, and `check.sh` downloads it only for the `apalache` and `fetch` commands.

**Types.** Apalache's type checker needs a type for every constant and variable. The PlusCal
translator rewrites the variable declarations of the translation, so the annotations cannot live
there; instead each checked model has a typed wrapper module (`claims/ClaimsApalache.tla`) that
declares every constant and variable with its type and instantiates the model unchanged, with
model values written as strings. The checks run the model's own `Init` and `FullNext`. Typing model
1 took three edits to `Claims.tla`, none of which changes its meaning, and TLC passes every
configuration as before: `CountsFor` takes a call and an index instead of a record (Apalache cannot
type a record parameter), the m-of-n count ranges over `DOMAIN dlog[c]` instead of
`1..Len(dlog[c])` (Apalache needs constant range bounds), and the resume gate's `CHOOSE` names its
bound variable `y` instead of shadowing the `with` variable `x`.

**Configurations.** A model's Apalache configurations live in its `apalache/` directory, which TLC
never reads. Each is a TLC-style `.cfg` (Apalache reads the same format) that sets the constants
the checks fix, and names its module and its checks in comment lines; `check.sh` runs every check
and compares the result:

```text
\* SPEC: ClaimsInductive.tla
\* CHECK: pass | --cinit=CInit2x2x1 --init=IndInit --inv=IndInv --length=1
\* CHECK: invariant EffectNotReachable | --cinit=CInit2x2x1 --init=IndInit --inv=EffectNotReachable --length=0
```

A `pass` check must report no error; an `invariant <Name>` check must report that invariant
violated (exit status 12), which is how the vacuity and regression checks are stated; a
`typecheck` check runs only Apalache's type checker (`toolcall/apalache/typecheck.cfg` keeps model
9's wrapper typed until it has checks of its own). A configuration in a model's `apalache/tlc/`
directory is run by TLC on the module its `SPEC` line names, and must find no error.

**In CI.** The **Apalache (nightly)** jobs of `models.yml` run `check.sh apalache <file.cfg>`, one
job per configuration in parallel (the largest check takes hours, and a GitHub job at most 6), on
the nightly schedule and on demand, beside the TLC nightly job; no pull request runs them, except the cheap guards: the
**Models (Apalache typecheck)** job of every pull request that changes a model (a dependency of the required **Models** check) runs each model's
`apalache/typecheck.cfg` and `claims/apalache/smoke.cfg` (the inductive scope's two length-0 checks), so a constant or variable
added to a spec without its substitution, type or assignment (a parse, type or assignment break) fails the pull request, not a nightly; a gap in what `IndInv` says (a label or ghost value it does not cover) still passes the gate and is found by the nightly's TLC cross-checks and step checks. Results for model 1 are in [Apalache results](#apalache-results).

## Keeping the code and the models in step

Milestone M4 of the plan (section 6.3): the Go code each model describes is marked, and CI fails a
change to marked code that does not change the model.

**Region markers.** Each Go region a map row names is wrapped in line comments that name the model,
by its directory under `spec/tla`, and the model actions (PlusCal labels or TLA+ operators) the
region implements:

```go
// protocol:claims begin Claim ClaimRetry ClaimInsert ClaimNS
func (j *Journal) claim(ctx context.Context, runID, key string, rec Record) (bool, Record, error) {
	// ...
}
// protocol:claims end
```

A marker above a declaration is followed by a blank line, so it is not part of the doc comment.
Regions of one model do not nest; regions of different models may overlap (the run's Load is
`Open` in both model 1 and model 8). Model 10 (`lifecycle/`) marks the lease, recovery, drive and resolution code, and P14's Run API: the drive's `run:start` and limit amendments, its cancellation checks and end-marker read-back, `Cancel` and `Status`. Model 11 (`delegation/`) marks `audit`'s `AttenuatingSubAgent`, the sub-agent tool, the programmatic sub-run admission and links, the loop's hold and halt rules, and the saga's rollback walk. Model 12 (`sessions/`) marks `agent/session.go`'s handle load, turn start, `SendOnce` lookup, seed, drive and append, the session run IDs in `agent/keys.go`, and P14's `Cancel`. Model 15 (`identity/`) marks the code of the approver-identity design that is on main (`VerifyChain`, `EvaluateStatus`, `AuditedStore.Reanchor` and `TallyApprovals`) and lists the rest in its no-code list until that code lands. Model 2 (`protocol/`), model 13 (`probes/`) and model 14 (`notify/`) are design models with no Go code yet,
so they have no map and no markers.

**The checks.** `go run ./internal/tools/modelsync` (the Lint job, on every pull request, in the
merge queue and on main) fails when:

- a marker is malformed, unpaired, nested in its own model, or names a model with no directory;
- a marker names an action the model's spec (`spec/tla/<model>/<Model>.tla`) does not define, or
  its map below does not list (a rename in the spec, the map or the code);
- an action the map lists is not defined in the spec, or has no marker, unless the map's no-code
  list names it (a caller, a crash, a historical rule).

The maps are found by two comments on the lines before each table:
`<!-- modelsync: no-code <model> <Action> ... -->` (optional) and `<!-- modelsync: map <model> -->`.

**The path rule.** With `-base` (on a pull request, the base branch; in the merge queue, the
batch's base), modelsync diffs the merge base against the head. A change that touches a marked
region of a model (a line inside it, its markers, or lines deleted from it; a moved file counts as
deleted and added) and changes no file under `spec/tla/<model>/` fails, unless a commit message in
the range or the pull request's description holds an override line:

```text
Protocol-Impact: none (<reason>)
Protocol-Impact: claims,spend none (<reason>)
```

The first form covers every model, the second only the models it names. The reason is required,
and a line that does not parse, or names no model, fails the check. Use it for a change that leaves
the modelled behavior as it is (a rename, a comment, an error message); a change to a rule changes
the model. Every override used is printed in the log and as a warning annotation on the pull
request, so the reviewer sees it. The Lint job reads the description when it runs: after adding
the line to the description, re-run the job, or put the line in a commit message. In the merge
queue, the descriptions of every pull request in the batch are read.

```sh
go run ./internal/tools/modelsync                     # the consistency check
go run ./internal/tools/modelsync -base origin/main   # and the path rule against main
```

The Lint job also runs `TestProtocolVocabulary` (package `agent`) on every change, spec-only ones
included: the record kinds of the vocabulary block in `claims/Claims.tla` (`\* vocabulary: begin`
... `\* vocabulary: end`) must match the kinds the claim code's key constructors and record kinds
map to, in both directions, and every constructor's keys must parse back to their kind.

**A new model.** A model that describes Go code (model 9, tool calls, when it lands) comes
with its markers in the same pull request: its directory and `<Model>.tla`, a map section in this
README with the two anchor comments, and a `// protocol:<model> begin ...` region around every Go
region a map row names. modelsync then holds it to the same rules; a model with no map yet is not
checked against the code.

## Layout

```text
spec/tla/
  README.md          this file, with the model-to-code maps modelsync reads
  tools.lock         pinned tool versions and SHA-256 checksums
  check.sh           fetch, translation check, TLC runs, expected-result checks
  claims/
    Claims.tla       model 1: the PlusCal algorithm, its translation, crashes, late commits,
                     and the properties
    ClaimsMC.tla     named placements of drivers, processes and calls, and symmetry sets, which
                     the configurations select with <-
    ClaimsApalache.tla  the typed wrapper Apalache checks (see Apalache)
    ClaimsInductive.tla the inductive invariant of model 1's safety properties
    apalache/        the Apalache configurations (no TLC group reads them), and in tlc/ the TLC
                     checks that IndInv is a plain invariant
    *.cfg            the configurations (group ci or nightly)
    regress/         historical rules, each of which must still produce its counterexample
    findings/        open findings, which fail until they are fixed (none open at present)
    limits/          accepted behavior, stated as an expected violation
  flows/, protocol/, spend/, toolcall/, lifecycle/, delegation/, sessions/, probes/, notify/, identity/, stop/, caps/
                     models 7, 2, 8, 9, 10, 11, 12, 13, 14, 15, 16 and 17, laid out the same way (toolcall/ also
                     holds ToolCallApalache.tla, model 9's typed wrapper, not yet checked; notify/
                     also holds NotifyLifecycle.tla, model 14 composed with model 10)
```

## Model 1: claims and attempts

### What is modelled

One run; one or two logical calls (a tool call that is not retry-safe, or a Step that is not); for
each call, its attempt markers (`attempt:tool:<id>` or `attempt:step:<name>`, then
`attempt:retry:<n>:...`), the not-started keys `attempt:not-started:<claim>:<marker>`, and its
result key. Drivers belong to processes: two drivers of one process share `pendingClaims` and the
in-flight step calls (`shareFlight`), as two Journals over one store value do; drivers of different
processes share only the store. Optionally, an operator resolving halts (`ResolveHalt`), and a
caller that issues a new call when it reads a failure (the model's own conversation).

Every `Store.Insert` is one atomic step with three replies: `ok` (the first writer of the key wins,
A1), `err_nc` (error, not committed) and `err_c` (error, committed). The caller sees only "error".
Under `LateCommit` (weak A3, open question 2 of the plan) a fourth reply, `err_late`, returns an
error and commits at any later step, or never. A process crash may happen at any step of any of its
drivers, which is also every placement of "crash before" and "crash after" a write. A cancellation
may land between a won claim and the call.

Abstracted away: record encoding, salts, `Seq` and pagination (A2 is assumed); the journal header;
failed reads (a failed read fails the drive and changes nothing, so it is a re-drive); lease
internals (a leased driver holds the run's lease for its whole drive, and a crash releases it);
wall-clock time (`WithMinHaltAge` is an assumption, below); a lease that expires under a live
holder (two leased drivers exclude each other here; a holder that stalls past its TTL is model 3);
retry-safe Steps and tools, which write no marker.

Also modelled, each in its own configurations:

- **One marker key (`Kind = "flow"`).** `ClaimAttempt` on a single key, as a plan flow node that is
  not retry-safe uses it (`plan/flow.go`): the drive halts on any marker of the step, voided or
  not; the claim retries remembered ids and takes a fresh id as `claimNext` does, but a lost claim
  halts, and a body error records nothing.
- **The `maxPendingClaims` eviction (`MaxEvict`).** At any step, a process may forget every id it
  remembers for one marker key.
- **An operator in a driver's process (`ResolverProc`).** The resolution's `ClaimAttempt` shares
  that process's `pendingClaims`, and its `store.Do` on the result key shares the process's
  in-flight calls (`shareFlight`): a driver's winning call can join the resolution's write and the
  resolution can join a driver's call. The process's crash kills the resolution.

Claim ids are allocated as the smallest id nothing in the state refers to, so re-drives do not grow
the state space; the protocol compares ids only for equality, which makes this sound.

### The rules

The model states the rules of P6a (#92) after its third review:

1. Every claim inserts its marker under a fresh claim id, so a won claim's not-started key is
   empty (`WonKeyEmpty`), and only a not-started record voids an attempt.
2. If the marker's Insert errors, the claim records a not-started record under its own id. Any
   failed not-started write (`Journal.notStarted`, wherever it is called from) leaves the id
   remembered in the process, in `pendingClaims`, which holds a set of ids per marker key.
3. A remembered id is never used to run. The next claim of that marker key in the process takes
   back every remembered id and writes each one's not-started record again (voiding its marker if
   that committed; a failed write remembers the id again), then claims with a fresh id; a voided
   marker moves the claim to the next numbered attempt.
4. The tool resume gate, before it halts on a live marker, retries the not-started record of that
   marker's claim if the process remembers it; if the retry succeeds, the call claims its next
   attempt instead of halting.
5. A Step that loses the claim joins the process's in-flight call of the step (a failed call is a
   `HaltContended` halt), or reads the result, or halts (`HaltCrashed`); it never starts a flight
   of its own. A claim winner joins a flight already in
   the process and, if it fails, records its own attempt as not started.
6. A tool that loses the claim halts (`HaltContended`).
7. Halt resolution refuses while a live driver may be running: under a store that leases runs, it
   holds the root run's lease (a session turn's run, for a turn and its sub-runs: #137) while it
   resolves (MemStore, `store/postgres`, and `store/sqlite` as
   of #92), and only leased drivers are seen; otherwise it needs `WithMinHaltAge`, and then (F2's
   fix) it first claims the attempt after the live one with `ClaimAttempt`, refusing if a driver
   holds it; if its result write errors, that attempt stays live (F3's fix). It claims on the
   lease path too (F4's fix); `WithoutLiveDriverCheck` skips both the check and the claim.

### Model-code map

Each label is one atomic step: one store round trip or one local decision. Function names are
those of #92 (P6a); where #92 has not yet adopted a rule, the step names the rule.

<!-- modelsync: no-code claims Start Hold LoserLead RNotStarted Finish Crash LateApply -->
<!-- modelsync: map claims -->
| Label | Go |
|---|---|
| `Start` | the caller issuing the call: a model turn naming the tool-use id, or code calling `Step` |
| `Open` | the drive's one `Load` (`Journal.open` in `Agent.runLoop`; `journalStep`'s `j.Get`); on the tool path, `liveAttempts` and the resume gate's loop in `Agent.runLoop` |
| `GateTake`, `GateWrite` | the resume gate's retry of a remembered claim (rule 4): `pendingClaims` membership of the live marker's id, then `Journal.notStarted` |
| `Claim` | one iteration of `Journal.claimNext`: `pendingClaims.take` in `Journal.claim` |
| `ClaimRetry` | `Journal.claim`: `pendingClaims.takeAll`, then `Journal.notStarted` for each taken id (rule 3) |
| `ClaimInsert` | `newClaimID`, `Journal.insert` of the marker (`Store.Insert`), and the `got.claim == id` check |
| `ClaimNS` | `Journal.claim`'s error path: `Journal.notStarted`, which remembers the id on failure |
| `Hold` | historical only (`Bug = "HeldPin"`): `Journal.holdClaim` and `StepClaimHeld` |
| `Lost` | `Journal.claimNext` and `Journal.voided`; on the tool path the `!won` halt of the tool call |
| `Join`, `LoserRead`, `LoserWait` | `journalStep`'s loser branch: `joinFlight`, then `j.Get`, else the halt |
| `LoserLead` | historical only (`Bug = "LoserLeads"`): the loser's probe through `Do` starting the flight |
| `Win`, `WinnerWait` | `Journal.doFresh` (the tool path too): `shareFlight` on the result key |
| `Call` | the `doFresh` closure: `journalStep`'s `ctx.Err()` check and `started.Store(true)`, the tool call's `sctx.Err()` check and `called.Store(true)`; a Step body that pauses returns `stepPauseError` |
| `Record` | `Journal.insert` of the result inside `doFresh` |
| `NotStarted` | `recordNotStarted` / `Journal.notStarted` after `!started` or `!called` |
| `Finish` | the drive's end; any outcome but the call's result is driven again (`Recover`, `RecoverLoop`, a re-run) |
| `RCheck` | `resolveHalt`: `checkNoLiveDriver` (the lease), the `WithMinHaltAge` check, `liveAttempts` |
| `RClaim`, `RRetry`, `RInsert`, `RClaimNS` | F2's fix, `resolveHalt`'s `ClaimAttempt` on `nextAttemptStep` of the live attempt (`ResolveClaim = TRUE`): `Journal.claim`'s retry of remembered ids, its fresh-id Insert, and its error path |
| `RWrite`, `RRecord`, `RWait` | `resolveHalt`'s `store.Do` on the result key: `Journal.Do` through `shareFlight` when the resolver runs in a driver's process |
| `RNotStarted` | historical only: `resolveHalt`'s `recordNotStarted` of its own attempt after an errored write (`ResolveVoidOnError = TRUE`, #92 at `06408db`; finding F3) |
| `RRelease` | the lease's release |
| `Crash(p)` | a process dies: its drives restart, its `pendingClaims` and flights are gone, its lease lapses, a resolution running in it stops |
| `Evict(p)` | `claimMemo.remember` dropping the oldest marker keys past `maxPendingClaims` |
| `LateApply` | weak A3 only: a write that returned an error commits now |

`WithMinHaltAge` cannot be checked in an untimed model. `LiveCheck = "minAge"` encodes it as the
assumption it rests on: a drive that holds the live attempt's claim (`Window`: from the claim's
error path or its win until its result or not-started record) is over before the minimum age has
passed. A claim remembered in `pendingClaims` is not a drive, and its process may retry its
not-started record at any later time; finding F2 is about exactly that.

### Properties

| Property | Kind | Statement |
|---|---|---|
| `AtMostOnce` | invariant | the effect of each call fires at most once |
| `AtMostOncePerIntent` | invariant | across a call and the call the caller issued after reading it failed, at most one fire |
| `NotStartedExclusive` | invariant | no not-started record exists for a claim whose effect fired |
| `WonKeyEmpty` | invariant | a won claim's not-started key is empty (rule 1) |
| `NoLiveOverride` | invariant | a driver that called the effect never finds a resolution in place when it records |
| `WinnerNeverHalts` | invariant | a driver that won a claim never returns a halt |
| `AtMostOneLive` | invariant | at most one driver-claimed attempt of a call is live |
| `BoundNotHit` | invariant | no driver is ever blocked by the attempt bound or the id pool |
| `ResultStable` | action | a recorded result is never replaced |
| `Progress` | liveness | a provably unstarted effect does not halt for ever |
| `ProgressModuloEviction` | liveness | `Progress`, also excusing a live attempt whose remembered claim an eviction forgot |
| `EffectNotReachable` | vacuity | must be violated in every passing configuration |

`Progress` says that each issued call eventually has a recorded outcome for ever, unless the effect
fired or a crash erased the only knowledge that a live attempt never called it:

```tla
Excused(c) == fired[c] > 0 \/ \E x \in Gens : Live(c, x) /\ marker[c][x] \in lost
Progress   == \A c \in Calls : <>[](~Issued(c) \/ Recorded(c) \/ Excused(c))
```

Fairness: every driver step is weakly fair, so a driver that can re-drive does. Crashes, error
replies, cancellations and late commits are faults with finite budgets and no fairness, so TLC
checks every order in which they happen and then stop. The operator is never assumed to resolve
(its check step is not fair; once it has checked, it writes).

Bound sufficiency, so a bound can never pass for a liveness failure or hide one: every way to void
an attempt consumes an error reply or a cancellation, and `MaxGen` is at least the sum of those
budgets (one more with a resolver that claims); the claim-id pool is larger than the ids the state
can hold at once; and `BoundNotHit` fails if a driver or the resolver is ever blocked on either
bound, so a bound that is too small is reported as a configuration error, not as a result.

Symmetry: in the configurations whose drivers share a process and a call, the drivers are a
symmetry set (`DriverSym`, `PairSym`). TLC does not combine symmetry with liveness, so the liveness
configurations run without it, and so do the configurations with drivers in different processes.

### Configurations

On every pull request and in the merge queue (`ci`, `regress`, `finding`, `limit`). States are
distinct states; times are TLC's own, measured on a development machine (Apple M1 Pro, 8 workers;
the `-a1` rows on an Apple Silicon machine, 4 workers). The whole pull-request set of every model,
vacuity runs and JVM starts included, took 7.6 to 10.7 minutes in one job on the CI runner (GitHub
`ubuntu-latest`, 4 vCPUs, four configurations at a time; runner speed varies); in six parallel
shards the Models workflow took 3.1 to 12.7 minutes from start to finish (median 4.9, middle half
4.5 to 6.1) over the last 40 successful pushes to main, 2026-10-12 and 13, the largest shard (model
1) about 3 to 3.5. It took 9 to 15.5 minutes before the largest configurations of models 1, 2, 7 and 8
moved to nightly (#132).

| Config | Path | Drivers, processes | Faults (error replies, crashes, cancels) | Attempts | Property | States | Time |
|---|---|---|---|---|---|---|---|
| `step-same-a1` | Step | 2 in 1 | 1, 1, 1 | 0..2 | safety | 146,864 | 3 s |
| `step-cross-a1` | Step | 2 in 2 | 1, 1, 1 | 0..2 | safety | 152,375 | 2 s |
| `tool-same-a1` | tool | 2 in 1 | 1, 1, 1 | 0..2 | safety | 69,179 | 1 s |
| `tool-cross-a1` | tool | 2 in 2 | 1, 1, 1 | 0..2 | safety | 155,019 | 2 s |
| `resolve-lease` | tool, resolver (lease) | 2 leased in 2 | 2, 1, 1 | 0..3 | safety | 106,133 | 1 s |
| `resolve-minage-claim` | tool, resolver (min age, the F2 fix) | 2 in 2 | 2, 1, 0 | 0..4 | safety | 531,951 | 11 s |
| `intent` | two Steps that pause, the caller, resolver (lease) | 2 leased in 1 | 1, 1, 0 | 0..2 | safety, per intent | 1,999 | <1 s |
| `intent-minage-claim` | two tool calls, the caller, resolver (min age, the F2 fix) | 2 in 2 | 2, 0, 0 | 0..3 | safety, per intent | 1,279 | <1 s |
| `live-step-same` | Step | 2 in 1 | 1, 1, 1 | 0..2 | `Progress` | 291,184 | 9 s |
| `live-tool-cross` | tool | 2 in 2 | 1, 1, 1 | 0..2 | `Progress` | 155,019 | 5 s |
| `resolve-minage-claim-a3` | tool, resolver (min age, F2 and F3 fixed) | 2 in 2 | 3, 0, 0 | 0..4 | safety | 739,260 | 6 s |
| `resolve-lease-claim` | tool, resolver (lease, F4's fix), a leased driver and a plain Run | 2 in 1 | 3, 0, 0 | 0..4 | safety | 349,939 | 6 s |
| `resolve-in-proc-tool` | tool, resolver in the drivers' process (min age, fixes) | 2 in 1 | 2, 1, 0 | 0..4 | safety | 297,618 | 4 s |
| `flow-same` | one marker key (plan flow) | 2 in 1 | 2, 1, 1 | 0 | safety | 6,530 | <1 s |
| `flow-cross` | one marker key (plan flow) | 2 in 2 | 2, 1, 1 | 0 | safety | 14,293 | 1 s |
| `evict-tool-same-a1` | tool, 1 eviction | 2 in 1 | 1, 1, 1 | 0..2 | safety | 71,812 | 2 s |

Nightly (and on demand, `workflow_dispatch`):

| Config | Path | Drivers, processes | Faults | Attempts | Property | States | Time |
|---|---|---|---|---|---|---|---|
| `step-same` | Step | 2 in 1 | 2, 1, 1 | 0..3 | safety | 2,282,585 | 12 s |
| `step-cross` | Step | 2 in 2 | 2, 1, 1 | 0..3 | safety | 2,004,380 | 11 s |
| `tool-same` | tool | 2 in 1 | 2, 1, 1 | 0..3 | safety | 1,417,253 | 8 s |
| `tool-cross` | tool | 2 in 2 | 2, 1, 1 | 0..3 | safety | 2,760,599 | 17 s |
| `evict-tool-same` | tool, 1 eviction | 2 in 1 | 2, 1, 1 | 0..3 | safety | 1,553,944 | 15 s |
| `live-tool-same` | tool | 2 in 1 | 1, 1, 1 | 0..2 | `Progress` | 128,325 | 4 s |
| `live-evict-step-same` | Step, 1 eviction | 2 in 1 | 1, 1, 1 | 0..2 | `ProgressModuloEviction` | 304,754 | 10 s |
| `live-step-same-a2` | Step | 2 in 1 | 2, 1, 1 | 0..3 | `Progress` | 4,541,292 | 2 min |
| `live-tool-same-a2` | tool | 2 in 1 | 2, 1, 1 | 0..3 | `Progress` | 2,817,680 | 1 min |
| `live-tool-cross-a2` | tool | 2 in 2 | 2, 1, 1 | 0..3 | `Progress` | 2,760,599 | 1 min |
| `live-memo-a3` | Step | 2 in 1 | 3, 0, 1 | 0..4 | `Progress` | 1,772,048 | 49 s |
| `deep-faults` | Step | 2 in 1 | 3, 1, 1 | 0..4 | safety | 31,402,708 | 2 min |
| `deep-drivers` | Step | 3 in 2 (2 + 1) | 1, 1, 1 | 0..2 | safety | 25,004,792 | 2 min 51 s |
| `deep-late-step-same` | Step, weak A3 | 2 in 1 | 2, 1, 1 | 0..3 | safety | 6,639,013 | 38 s |
| `deep-late-tool-same` | tool, weak A3 | 2 in 1 | 2, 1, 1 | 0..3 | safety | 3,040,107 | 17 s |
| `deep-late-step-cross` | Step, weak A3 | 2 in 2 | 2, 1, 1 | 0..3 | safety | 5,649,510 | 43 s |
| `deep-late-tool-cross` | tool, weak A3 | 2 in 2 | 2, 1, 1 | 0..3 | safety | 5,522,592 | 31 s |
| `deep-resolve-lease-same` | Step, resolver (lease) | 2 leased in 1 | 2, 1, 1 | 0..3 | safety | 79,460 | 1 s |
| `deep-evict-step-same` | Step, 1 eviction | 2 in 1 | 2, 1, 1 | 0..3 | safety | 2,602,491 | 31 s |
| `deep-resolve-in-proc-step` | Step, resolver in the drivers' process | 2 in 1 | 2, 1, 0 | 0..4 | safety | 5,715,586 | 41 s |
| `deep-resolve-in-proc-cross` | Step, resolver in d1's process | 2 in 2 | 2, 1, 0 | 0..4 | safety | 2,067,129 | 17 s |
| `deep-resolve-in-proc-a4` | Step, resolver in the drivers' process | 2 in 1 | 4, 0, 0 | 0..5 | safety | 15,988,971 | 2 min |
| `deep-resolve-lease-claim` | tool, resolver (lease, F4's fix), a leased driver and a plain Run | 2 in 1 | 2, 1, 1 | 0..4 | safety | 3,663,147 | 1 min |

The nightly set takes about 21 minutes on the development machine. The five safety configurations
at two error replies and attempts 0..3 (`step-same`, `step-cross`, `tool-same`, `tool-cross`,
`evict-tool-same`, 1.4 to 2.8 million states) run nightly; each has a pull-request counterpart
(`-a1`) with the same invariants at one error reply and attempts 0..2, 70,000 to 155,000 states,
so every path keeps a passing safety configuration and its vacuity run on every pull request.
`Progress` runs on every pull request with one error reply on the Step path (`live-step-same`) and
the tool path (`live-tool-cross`); `live-tool-same`, `ProgressModuloEviction`
(`live-evict-step-same`) and every liveness check with two error replies run nightly, since liveness checking cannot use symmetry
and costs several times a safety check of the same states. `deep-late-tool-cross` is nightly only
to keep the pull-request job short, and so is `deep-late-step-same`; weak A3 runs nightly.

### Regression configurations

Each is a rule an earlier review found wrong, restored behind the `Bug` constant. CI requires each
to fail with its named property; one that stops failing means the model lost the behavior or the
property weakened.

| Config | The historical rule | Expected | Trace |
|---|---|---|---|
| `regress/reuse-nohold` | #92 second review: a remembered claim id is reused for the claim and runs (`Bug = "ReuseNoHold"`) | `NotStartedExclusive` | 15 states |
| `regress/reuse-nohold-fire` | the same, checked for the double fire itself | `AtMostOnce` | 24 states |
| `regress/held-pin` | #92 third review, finding 1: the claim-held pin absorbs the reused claim's not-started record after a cancellation (`"HeldPin"`) | `Progress` | 22 states |
| `regress/gate-no-retry` | #92 third review, finding 2: the tool gate halts on a claim its process remembers (`"GateNoRetry"`) | `Progress` | 10 states |
| `regress/no-memo-after-call` | #92 third review, finding 3: a failed not-started write after a cancelled call is not remembered (`"NoMemoAfterCall"`) | `Progress` | 18 states |
| `regress/memo-overwrite` | finding F1 below: `pendingClaims` holds one id per marker key (`"MemoOverwrite"`) | `Progress` | 37 states |
| `regress/loser-leads` | #92 first review, finding 3: the Step loser starts the flight and the winner takes its halt (`"LoserLeads"`) | `WinnerNeverHalts` | 21 states |
| `regress/pause-as-failure` | #92 first review, fix 1: a Step's pause guard recorded as its tool's failure (`"PauseAsFailure"`) | `AtMostOncePerIntent` | 16 states |
| `regress/resolve-no-check` | #90 F2: resolution with no live-driver check (`WithoutLiveDriverCheck`) | `NoLiveOverride` | 11 states |
| `regress/resolve-no-check-intent` | the same through the caller: "not charged", a new call, a second fire | `AtMostOncePerIntent` | 17 states |

### Accepted limits

Configurations in `limits/` state behavior the design accepts, as an expected violation, so it
cannot change silently:

- `limits/flow-progress`: a plan flow node whose claim errored after its marker committed halts
  for ever, since flows have no numbered re-attempts until P5b lowers them onto `claimNext`
  (`Progress`; 1 error reply, 9 states).
- `limits/evict-progress`: an eviction forgets the only record that a live attempt never started
  (`Progress`; 2 error replies, a cancellation and an eviction). `live-evict-step-same` shows the
  eviction costs nothing else, and `evict-tool-same` and `deep-evict-step-same` that it never
  costs safety.
- `limits/resolve-unleased-driver`: #90's documented limit. The lease check sees only drivers
  that hold the run's lease; a plain `Run` holds none, and a resolution overrides it
  (`NoLiveOverride`).
- `limits/lease-plain-run-claims-first`: the same limit through the caller, with the claim of the
  next attempt in place (suspicion (a) of the #103 re-review). A plain `Run` that holds the live
  attempt when the leased resolution reads the history, whether it claimed that attempt directly
  or after voiding the one before it through a remembered claim, is overridden, and a "not
  charged" verdict makes the caller's new call fire again (`AtMostOncePerIntent`, 19 states).
  `PlainRunIdleAtCheck` excludes exactly this case (a plain run holding the live attempt at the
  check) and nothing else, and with it `resolve-lease-claim` passes, so the suspicion is this
  limit, not a separate double fire.
- `limits/resolve-over-voided-attempt`: reachable and harmless (suspicion (b) of the #103
  re-review). Between the resolution's history read and its claim, a process retries a remembered
  claim's not-started record and voids the live attempt; the resolution still claims the next
  attempt and records its verdict for an effect that never ran (the probe
  `ResolveOnlyLiveAttempt` is violated, 14 states). The verdict the model's operator gives is
  true ("not charged"), no effect fires, and every safety property holds in the same model
  (`resolve-minage-claim-a3`, `resolve-lease-claim`): the driver that voided the attempt loses
  the next one to the resolution and reads its verdict.

### Apalache results

**The inductive invariant.** `claims/ClaimsInductive.tla` defines `IndInv`, the conjunction of:

- `TypeOK`: every variable in its range. The fault counters (`ambig`, `crashes`, `cancels`,
  `evictions`) are any natural number.
- `Locals`: what a driver's or the resolver's position says about its own variables (a driver at
  `GateWrite` holds a remembered id, a driver at `Lost` lost to another id, a driver at `Record`
  fired under its own claim).
- `Chain`: attempts are claimed in order. A driver claims attempt x (writes its marker, has a late
  marker write in flight, or works on it) only once every earlier attempt is voided; the
  resolver's claim sits on the attempt after the live one it checked.
- `Fired`: an attempt that fired keeps the firing claim in its marker, no not-started record names
  that claim, and nothing that could write one (a remembered id, a retry list, a late
  not-started write, the resume gate's write) holds it; only the driver that fired still knows it.
- `Holders`: a driver holding a won claim (`Win`, `WinnerWait`, `Call`) is the only holder of its
  id, the call has not fired, and no resolution of the call is recorded or claimed; a driver at
  `Record` finds no resolution either.
- `Resolver`: once the resolver has checked the live attempt, no driver holds that attempt's claim
  while running (the check's assumption), and once it has claimed the next attempt, that marker
  stays live and nothing could void it, so no driver wins an attempt of the call again; a recorded
  resolution comes from such a resolver, and "not charged" only for a call that never fired.
- `Intent`: the caller's second call moves only after the first reads as not charged.

**What it proves.** `apalache/inductive-*.cfg` each run three checks of at most one step: `Init`
implies `IndInv` (`--length=0`); from any state satisfying `IndInv`, every `FullNext` step leads to
a state satisfying it (`--init=IndInit --length=1`, where `IndInit` generates every such state);
and `IndInv` implies the properties (`IndProps`). Together: `AtMostOnce` and `NotStartedExclusive`
(and, in the resolver scope, `NoLiveOverride` and `AtMostOncePerIntent`) hold in every reachable
state, at any depth. `IndInv` does not mention the fault counters, so a state satisfying it with
the counters at 0, where every fault is enabled, does too: the result holds for any number and mix
of error replies of every kind, late commits, crashes, cancellations and evictions within the
run's claim ids (8, or 6 in the resolver scope) and attempts 0..3. Claim ids are never reused, and
a claim blocks when none is free, so the id pool bounds the number of claims in a covered run, and
with it the faults that force a new claim. A
fourth check is for vacuity: `IndInv` admits states in which the effect
has fired.

**Assumptions and bounds.** The current protocol (`Bug = "none"`), no approval gate (model 1b),
and the constants of each configuration:

| Configuration | Drivers, processes, calls | Attempts, claim ids | Halt resolution | Properties | Result |
|---|---|---|---|---|---|
| `inductive-2x2x1` | 2, 2, 1 | 0..3, 8 | none | `AtMostOnce`, `NotStartedExclusive` | inductive; 40 minutes on the CI runner for the four checks (the step check took 78 minutes on the development machine under load) |
| `inductive-resolver` and its four `-step-*` shards | 2, 2, 2 (the second call is issued when the first reads as not charged) | 0..3, 6 | the fixed resolution, lease or minimum-age check, in either process or neither | `AtMostOnce`, `NotStartedExclusive`, `NoLiveOverride`, `AtMostOncePerIntent` | inductive; on the CI runner the base checks take 2 minutes and the step shards `StepD1` 2 h 48 min, `StepD2` 2 h 50 min, `StepResolver` 54 min, `StepEnv` 2 min, in parallel |

Each configuration leaves to the solver which process each driver runs in, which call it drives,
each call's kind (tool, Step or plan flow), whether a Step pauses, which drivers hold the lease,
and whether errored writes may commit late (`CInit*` in `ClaimsApalache.tla`), so one check covers
every placement. What stays bounded is the number of drivers, processes and calls, the attempt
numbers (`0..MaxGen`) and the claim-id pool (`1..MaxIds`): a behavior that needs more attempts or
more claim ids than that is not covered, since a driver in the model blocks at those bounds (TLC's
`BoundNotHit` checks that its own configurations never do; nothing checks it here). The resolver
scope assumes the fixed resolution (`ResolveClaim`, `ResolveVoidOnError = FALSE`) and, under the
lease check, that no plain run holds the live attempt at the check (`PlainRunIdleAtCheck`, #90's
accepted limit, which `limits/lease-plain-run-claims-first` states). That the invariant is
inductive for every larger number of drivers, attempts or ids is plausible (it quantifies over
them uniformly) but not checked.

**An inductive invariant is also a true one.** A conjunct added to exclude a counterexample to
induction could be false of some reachable state, which would make the induction check pass for
a property while ruling out real behavior. So TLC checks `IndInv` itself as a plain invariant on
every reachable state of the configurations in `apalache/tlc/` (no TLC group runs them; `check.sh
apalache` does, nightly, and so does `spec/tla/check.sh apalache spec/tla/claims/apalache/tlc/<name>.cfg`):
`minage-in-proc` (halt resolution with the minimum-age check in the
drivers' process, a Step and a tool call, weak A3; 8,988,594 distinct states, 10 min 47 s on the
development machine) and `lease-cross` (the lease check, drivers in two processes, one leased,
cancellations and an eviction; 4,142,552 states, 5 min 9 s) and `two-calls` (each of the intent's
two calls with its own driver, so `AtMostOncePerIntent` meets a live second call; 11,981 states, 3 s). All pass with
every conjunct.

**How the invariant was found.** Each counterexample to induction Apalache reported was a state
the invariant did not yet exclude, never a reachable violation: a driver at `GateWrite` holding a
remembered id outside every custody set, a driver holding the resolver's claim id, the resolver
at `RNotStarted` (which the fixed resolution never reaches), and the resolver's claim id as the
marker of an attempt other than the one it claims. Each added one conjunct.

**Bounded symbolic checks.** On this model they reach far less than TLC. Each step is a
disjunction of a few hundred transitions (every label of every driver and of the resolver,
crashes, evictions, late commits), and Apalache checks each one at each step. Measured on the
development machine (Apple Silicon, shared with other work, so the times are rough): three drivers
over two processes on one call with every placement, kind and LateCommit left open reached 4
steps in about 25 minutes; two drivers on two calls with the resolver and the caller, 2 steps in
about an hour; model 9 (one call, its kind, saga and timeout left open), 8 steps in 75 minutes.
The arrays SMT encoding (`--smt-encoding=arrays`) was faster for the first steps and then stalled
on single queries for over 30 minutes. An effect needs at least 7 steps to fire in model 1 (13 in
model 9), so a check that short says nothing about the fire properties, while TLC searches the
same kind of configuration to its full depth (25 to 61 steps) in seconds. The nightly job
therefore runs no bounded check of the properties. It runs one bounded regression, to show the
symbolic check can fail on this model: with fixed placements (`apalache/regress-resolve-no-check`),
Apalache must find #90's F2, a resolution with no live-driver check overriding a driver that
called the effect (`NoLiveOverride`), which it does within 12 steps (TLC's trace is 11 states) in about an hour on the development
machine under load.

### Findings

Found by this model in the rules #92 adopted; each is a counterexample, and each needs a
deterministic Go test before its fix (M2 of the plan). F1 to F3 are fixed in #92 at `42f7419`
and F4 at `2c8d2db`, and their counterexamples are regression configurations now.

- **F1: `pendingClaims` holds one id per marker key.** `claimMemo.remember` replaces the id stored
  for a key. Two claims of one marker key in one process can each fail a not-started write: a
  winner cancelled before the call whose record fails (its marker is live), and a concurrent
  claimant whose marker Insert and not-started record both error. The second `remember` replaces
  the first id, the retry then voids the wrong claim, and the live marker, whose effect never ran,
  halts for ever with no crash. Needs three error replies and a cancellation
  (`regress/memo-overwrite`). The model's rule 2 holds a set of ids per key, and every retry drains
  it; `live-memo-a3` checks that nightly.
- **F2: `WithMinHaltAge` does not cover a remembered claim.** The age is measured from the live
  attempt's marker, and the model assumes every drive holding that claim is over by then. But the
  claim's process remembers the id and may retry its not-started record at any later time (rules
  3 and 4): the retry voids the attempt, the process claims the next one and calls the effect, and
  a resolution checked just before writes its verdict first. The live driver's result is then
  lost, and if the verdict was "not charged", the caller asks again and the effect fires twice
  (`regress/minage-revoid`, `regress/minage-intent`: two error replies, no crash). The lease
  check is not affected, since leased drivers cannot drive while the resolver holds the lease. A
  fix the model checks (`ResolveClaim`, configs `resolve-minage-claim` and `intent-minage-claim`):
  before it writes, the resolver claims the attempt after the live one under its own id; a driver
  that voids the live attempt later loses that claim and reads the resolution, and if a driver
  already holds it, the resolution refuses. #92 adopted this fix at `06408db`.
- **F3: the F2 fix voids its own attempt after an errored write.** `resolveHalt` records its
  claimed attempt as not started when `store.Do` on the result key returns an error, but the
  write may have committed. A driver in its claim loop (it voided the live attempt through a
  remembered claim, and lost the next one to the resolution) then sees that attempt voided,
  claims the one after, and calls the effect under the recorded resolution; with a "not charged"
  verdict the caller asks again and the effect fires twice (`regress/resolve-void-on-error`,
  `regress/resolve-void-on-error-intent`: three error replies, no crash, 28- and 33-state
  traces). The model's fix (`ResolveVoidOnError = FALSE`, every other resolver config): after an
  errored write, the resolution's attempt stays live, and the call halts until it is resolved
  again. `resolve-minage-claim-a3` checks it with three error replies, and
  `deep-resolve-in-proc-a4` with four and the resolver in the drivers' process.
- **F4: on the lease path, a plain `Run` revives a leased driver's remembered claim.** The
  lease check sees only leased drivers (#90's documented limit), and the resolution does not claim
  the next attempt on that path. Even when no unleased driver holds the live claim at the check
  (`PlainRunIdleAtCheck`), a plain `Run` in the process of the leased driver whose claim errored
  takes that remembered claim, voids the live attempt, and claims the next one while the
  resolution records its verdict (`regress/lease-revival`: two error replies, no crash, 22
  states). The fix, adopted by #92 at `2c8d2db`: claim the next attempt on the lease path too
  (`resolve-lease-claim`, three error replies; `deep-resolve-lease-claim` nightly, with a crash
  and a cancellation). A plain `Run` that holds the live claim at the check stays #90's limit
  (`limits/resolve-unleased-driver`).

The `findings/` configs flip to `pass` when the code is fixed.

## Model 1b: the approval gate

An extension of model 1 in the same spec: before a tool call claims its attempt, the loop's
pre-pass applies the call's approval gate, and the claim protocol, crashes, faults and halt
resolution all run around it.

### What is modelled

- **1-of-1 (`Approve`).** `approval:<id>` holds the first decision recorded (`Approve1`, either
  verdict, at any time).
- **Deadlines (`HasDeadline`).** The clock may pass the gate's recorded deadline once (`Expire`).
  A decision recorded after it is late (`late` on an m-of-n record; a 1-of-1 decision recorded
  after it is `"late"`, which the gate reads as the expiry). A gate past its deadline with no
  terminal count records the expiry where its outcome goes: the tally (`exp`) under its name, or
  the 1-of-1 decision (`"exp"`, `ApExpire`), so an expiry and a passing tally race for one record.
  The model treats a decision's time stamp and its write as one step. The race in which a decision
  stamped before the deadline is written after the gate read the journal (it does not count, the
  expiry stands, and readers label it `ReasonAfterExpiry`) is checked by the Go test
  `TestDeadline_OnTimeQuorumRacingExpiry`, not by the model. Deadlines on plan flow node gates
  are checked by Go tests (`plan/deadline_test.go`), not by model 7.
- **m-of-n (`SubmitDecision`).** Each decision is its own record, in journal order: the approver
  id it names, the person who signed, the verdict, the key it was signed with, and whether it was
  signed over this exact call or another call or other arguments (`Subjects`). People sign as an
  approver with a key they hold that a resolver maps to it (`KeyOf`, `KeyOf2`, `Holder`); an
  actor holding no key (`hx`) forges. An identical resubmission adds nothing. The model abstracts
  the signature scheme to `valid` (the verifier accepts the signature under a key the approver's
  verifier holds), so adding a scheme (ECDSA P-256) changes no rule here. A randomized scheme
  signs one decision to different bytes each time, so a resubmission is a second record by the same
  approver; the counting rule already takes only an approver's first acceptable record, which is the
  case the model explores with two records by one approver.
- **Keys (#109).** Each approver's verifier accepts a set of keys (`KeyIDs`: several during a
  rotation, both components of a hybrid). The resolver (`keys`) may change once (`KeyOf2`), at any
  time, a count already under way included. The gate's check (`ValidateKeys`, every evaluation)
  refuses a policy with an approver the resolver knows with no key, or two approvers whose key sets
  meet; the count (`TallyApprovals`) never seats such an approver under the resolver as it is at
  the count, and leaves them out of the unreachable test, so a change can make the gate deny.
- **The counting rule (`TallyApprovals`).** An approver's decision is their first record whose key
  the approver's verifier accepts at the count and that was signed over this call; the tally passes with `need` approvals and is final once passed or
  unreachable. `quorumTally` reads the history afresh, uses a recorded tally if there is one,
  pauses on a count that is not final, and otherwise records the tally (first writer wins) and
  goes by the record the journal holds.
- **Deployments.** Each process has its own deployment of the tool's gate (`policy[p][c]`), which
  a redeploy may remove, loosen, tighten or change between that process's drives, while another
  process may still run the old one. `ApprovalPolicy.Validate`'s fold check (`FoldSame`) refuses
  a policy that lists one approver under two spellings.
- **Certificate-bound approvers (`CertKeys`, identity step 1).** A key in `CertKeys` is a leaf
  certificate's key, held by a person like any key (a reissued certificate under a new key is a
  second leaf of one approver). `RevokeLeaf` makes a leaf's validity false at any step, for good: the
  abstract predicate "the chain shows `E <= A(d)`", which model 15 refines. A decision under a revoked
  leaf does not count (`CountsFor`, `TrueDeciding`), so the approver's decision under the other leaf can.
  `SubmitCert` writes a decision carrying a chain (`ch`) and a decision time (`t`) under a leaf. The
  journal names a decision by (approver, verdict, decision time, leaf) (`NameClash`): a second record of
  one name is not written, so two decisions under different leaves are two decisions, and two chains
  for one leaf are one. A submission refused as a duplicate of a record that is not the same decision
  (another verdict, decision time or leaf) sets `squat`, so each of those fields is in the name for a
  reason a configuration checks (`TimeNotInName`, `VerdictNotInName`, `LeafNotInName`). The recorded tally lists the leaves of its seated approvals (`lfs`). The
  pre-execution status check (`ApExec`) sits between every passing tally and the claim, so a drive
  restarted by a crash or a redeploy goes through it too: a counted decision's leaf that now shows a
  revocation holds the call (`pause_approval`, the approvers decide again) whatever the recorded tally
  says. The hold supersedes the tally (`RevSuperseded`, the identity re-ask `approval-tally:<id>:ident-reask`):
  while the recorded outcome seats a revoked leaf the gate counts again, without the decisions under
  revoked leaves, and records the result as the next generation (`rt`, insert-once each, the last one is
  the outcome; at most one per leaf, since each needs a leaf revoked since the last), so a replacement
  decision under another leaf can execute (`ReplacementSupersedes`, `ap-cert-replaced`); `Bug = "NoReask"`
  is the permanent hold. The ghost `badRev` is set when the check saw a revoked leaf and the call ran
  anyway, and also when a drive reached the call without passing the check while a counted decision's
  leaf was revoked (`checked`, set at the end of `ApExec`), so a path that skips the check is caught
  even though the check never ran (`Bug = "ExecBypass"`). A revocation after the check and before the
  call is the published latency bound, not modelled.
  `ApExec` has no error branch: a storage or configuration error inside the check (as against a hold or a
  pause) is not modelled, so what the loop records for it is a Go test.
  Outside the model: the 1-of-1 gate (`one`) and step and flow calls go to the claim without `ApExec`
  and `SubmitCert` writes only m-of-n records, so a certificate-bound approver on the 1-of-1 path is not
  modelled; `RevokeLeaf` kills every decision under the leaf, so the `E > A(d)` case (a decision that
  stays valid) is model 15's; and there is no stale-status hold here (the pause for stale status is
  model 15's `ExecOK`, which refuses a status older than `ExecAge`).
  The check is one more step on every m-of-n path, so the state counts of the m-of-n configurations
  grew by 1 to 9 percent (behavior unchanged; the counts in the table are the new ones).
  Every configuration without `CertKeys` is unchanged (the new variables stay at their initial
  values and the new constants are `CertKeys = {}`, `DecTimes = {0}`, `Chains = {}`).
- **Taint, the escalation gate (`Tainted`, `TaintRefuse`, `MaxApproveEsc`; section 5.3 of the
  [untrusted content and amount caps](../../docs/design/untrusted-content-and-amount-caps.md) note).**
  A call of `Tainted` is requested by a turn that read untrusted content, in a run under a taint
  policy. Besides its tool's own gate (whatever it is, none included) it needs the escalation gate,
  a second instance with its own decision on the derived subject `<call>#taint` (`esc[c]`, the first
  decision recorded wins like `Approve`; `ApproveEsc`). Both are evaluated before the claim
  (`EscGate`, after the own gate has passed and before `Claim`): a call whose escalation instance
  has no decision pauses for approval, one denied is denied, and under the Refuse policy
  (`TaintRefuse`) the call is not run and not asked (the denial path). The escalation decision never
  replaces the own gate (no "weaker of the two"): `NoUnapprovedFire` still demands the own gate's
  approval. The ghost `badEsc` is set when a tainted call fires without a recorded approval on its
  escalation instance (or under Refuse). Not modelled: the escalation instance's own deadline and expiry, its m-of-n
  tally and its identity re-asks (the model gives it a single yes or no; the code runs the whole gate machinery,
  `evalGate`, on the second subject, so those rules are model 1b's own, checked on the tool's gate), the taint fold (a pure function,
  Go tests), and the gate-reason record (it only adds). `Tainted` is the set of calls that need the
  escalation instance: a call of a tool registered `TaintExempt` (a property of the registered spec, never
  read from a record), of a `ReadOnly` tool, or whose turn read no marked source is not in it. The
  Code-only fact: a recorded decision or tally on the escalation instance keeps being evaluated when taint no
  longer applies to the call (a recorded escalation denial is final), whereas the model fixes `Tainted`
  statically. The
  derived-subject decision goes through the existing `Approve`/`SubmitDecision` path (the code resolves
  `<call>#taint` to the call), so `ApproveEsc` has no region of its own. Every configuration but the `taint-*` ones
  has `Tainted = {}`, so their state spaces are unchanged.
- **A recorded denial is final.** The pre-pass denies a call whose Load read an `Approve(false)`
  or a failing recorded tally, whatever the gate is now (#70), and records the denial as the
  call's result.
- **Separation of duties (`ExcludePrincipal`).** A policy may exclude the run's requesters
  (`sod`): the approver id the run's `run:principal` names (`Requester`, or `"none"` when the run
  records none) and those of the runs above it (`Ancestors`, a delegated sub-run's chain, each an
  id or `"none"`), compared as the gate compares ids (equal, or one spelling of one under
  `FoldSame`). The gate's check (`checkRequester`, every evaluation, before a recorded tally is
  read) refuses such a policy for a run in whose chain a requester is unknown, or whose requesters
  leave fewer than `need` other approvers; the count never seats a requester, and seats no one when
  a requester is unknown. A requester's key holder (`h1` in the configs) signs like anyone else;
  only the seat is withheld. A recorded tally that passed without excluding the requester does not
  decide a gate whose policy excludes it (a redeploy added the exclusion, or another process still
  runs the old policy and recorded first): the gate counts again and records the outcome as a
  re-tally (`stally`, `approval-tally:<id>:sod`), which is the gate's outcome from then on
  (`Outcome`). A denial stays final. The requesters are facts of the run, journaled when it starts, so they
  are constants here; that a sub-run journals its parent's chain at its first drive is a pure
  function of the parent's journaled values, which the Go tests drive through a real delegation and
  its resume.

<!-- modelsync: no-code claims Redeploy ResolverChange SubmitCert RevokeLeaf ApproveEsc -->
<!-- modelsync: map claims -->
| Label | Go |
|---|---|
| `ApGate` | `Agent.runLoop`'s pre-pass: `decided`/`approvals` and `values` from the Load, then `t.Safety()` |
| `QTally` | `Agent.quorumTally`: `ApprovalPolicy.Validate` and the key check, `History`, the requester check (`checkRequester`), a recorded `ApprovalTallyStep` |
| `QCount` | `TallyApprovals` with the resolver as it is now: shared and keyless seats excluded (`ReasonSharedKey`, `ReasonNoKeyID`), and the requester under `ExcludePrincipal` (`RecordedPrincipal`, `ReasonRequester`, `ReasonNoRequester`); on an escalation instance whose policy separates approvers, also the approvers the call's own gate counted (`ReasonSibling`; modelled in flows, not here) |
| `QRecord` | `quorumTally`'s `step` recording the tally (retry-safe, first writer wins), or, over a tally the policy supersedes, the separation-of-duties re-tally (`ApprovalSoDRetallyStep`) |
| `QDecide` | `tallyGateOnce` after the write: the gate goes by the record the journal holds, and counts again when it is one the policy supersedes (another drive's weaker tally landed first) |
| `Deny` | the pre-pass's `Journal.put` of the denied result (`ExpiredResult` for an expiry) |
| `ApExpire` | the pre-pass's one-decision gate past its deadline (`openDeadline`, `pastDeadline`): the expiry recorded as the decision, insert-once (`approvalStep`, `expiredDecision`) |
| `Expire` | the clock reaching the gate's recorded deadline (`approval-deadline:<id>`, `ApprovalDeadline`); `countGate` leaves out decisions recorded after it (`lateFor`, `ReasonLate`), and `tallyGateOnce` records the expiry (`ApprovalTally.Expired`) under the name its count would take |
| `Approve1` | `Approve` |
| `Submit` | `SubmitDecision` (without `WithDecisionCheck`: the gate never depends on it). The record is named by the decision's identity, not its signature (`decisionIdentityStep`), so fewer records are written than the model allows (it forbids only an exact repeat and allows any other append); the counting rule ignores extra records, so no property depends on the count |
| `Redeploy` | a new deployment of a process's tools |
| `ResolverChange` | the verifier resolver answering differently (a rotation, a new key file) |
| `ApExec` | `preExecute` (agent/exec_gate.go): the gate's pre-execution status check (`ExecStatusAge`, and `ExecStatusAgeFor` per CA tier), the one function every path that can run the tool goes through, called by the base tool handler before the call is begun (the first execution, a drive restarted by crash recovery or `RecoverLoop`, a retry) and by a plan flow node before its body runs. It writes the exec hold (`ApprovalExecHoldStep`) for a revoked or no-longer-verifying counted decision and counts the next generation (`ApprovalIdentTallyStep`); stale or unknown status only pauses (`PendingIdentityStatus`, no record) |
| `EscGate` | the pre-pass's escalation gate (taint, PR9b): `escalate` (agent/taint_gate.go) decides what taint requires of the call, and the second `evalGate` on the derived subject `<call>#taint` or the Refuse result, after the own gate has passed and before the claim |
| `ApproveEsc` | the decision on the derived subject `<call>#taint` (`Approve` or `SubmitDecision` for the escalation instance): no code of its own, the decision goes through the existing `Approve`/`SubmitDecision` path and `FindToolCall` resolves the subject, so it stays in the no-code list above |
| `SubmitCert`, `RevokeLeaf` | identity step 1, not built yet: a decision carrying a leaf certificate and chain, named by (approver, verdict, decision time, leaf), and the CA revoking the leaf; marked when that pull request lands |

### Properties

| Property | Kind | Statement |
|---|---|---|
| `NoUnapprovedFire` | invariant | an effect fires under a gate only with a recorded sufficient approval for the firing drive's gate (an `Approve(true)`, a passing recorded tally or re-tally, and under an excluding policy an outcome that held separation of duties) |
| `TaintedNeedsEscalation` | invariant | a call of a tainted turn fires only with a recorded approval on its escalation instance, and never under the Refuse policy (with `NoUnapprovedFire`, which still demands the tool's own gate: both are enforced) |
| `DenialFinal` | invariant | a drive whose Load read a recorded denial never fires the effect, whatever the gate is now |
| `TallySound` | invariant | a passing recorded tally rests on `need` valid approvals, signed over this exact call, by distinct people (the holders of the signing keys) |
| `DenialSound` | invariant | a failing recorded tally rests on valid denials and seats the count excluded: an invalid record cannot force a denial |
| `NoStuckPause` | invariant | the gate never pauses for approvals that are already in (no lockout) |
| `ExpiredNeverRuns` | invariant | no drive fires the effect of a call whose gate, as the drive's deployment has it, recorded an expiry as its outcome |
| `LateNeverCounts` | invariant | a passing outcome never rests on an approval recorded after the deadline |
| `ExpiryAfterDeadline` | invariant | an expiry is recorded only once the deadline has passed |
| `OutcomeOnce` | action property | a recorded decision, tally or expiry never changes, so an expiry and a passing tally cannot both be the outcome |
| `NoExecAfterKnownRevocation` | invariant | the call never runs after the pre-execution check saw a counted decision's leaf revoked, on any path to the tool: the first execution, a drive restarted after a crash or a redeploy, a retry |
| `NoSquat` | invariant | no decision that differs from a journaled one (another verdict, decision time or leaf) is refused as a duplicate of it, so a record that does not count (a revoked leaf's, a junk record's) never keeps a genuine decision out of the journal |
| `ReplacementSupersedes` | invariant | the hold on a revoked leaf is not permanent: a recorded passing outcome that seats a revoked leaf is superseded (the identity re-ask) whenever the count without the revoked leaf's decisions passes and a generation is free |
| `ReplacementFiresNotReachable` | probe | expected violated (`ap-cert-replaced`): the call runs on a re-asked tally, a replacement decision under another leaf executing after the first leaf's revocation held it |
| `OneRecordPerDecision` | invariant | no two records of a certificate-bound approver share a name (approver, verdict, decision time, leaf), whatever chains they carry |
| `SeparationOfDuties` | invariant | a recorded tally or re-tally under a policy that excludes the requester was counted for a run that, with every run above it, records one, seats none of the requesters' approvals (the run's own or an ancestor's, under any spelling), and, when it passed, rests on `need` approvals from other approvers; and no effect fires under a gate that excludes the requester, as the firing drive's deployment has it, without an outcome that held separation of duties |

`AtMostOnce`, `NoLiveOverride` and the rest of model 1's properties are checked in the same runs.
A denial recorded after a drive's Load, on a process whose deployment has no gate, does not stop
that drive: the gate is gone, and no approval semantics applies to it; `DenialFinal` holds for
every drive that read the denial.

### Configurations

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `ap-one-cross` | ci | 1-of-1, two drivers in two processes with their own deployments; a redeploy removes the gate or makes it m-of-n; two `Approve` calls; 1 error reply, 1 crash | 175,641 | 4 s |
| `ap-m-cross` | ci | m-of-n (2 of 3), two drivers in two processes recording the tally concurrently; two decisions from the approvers or the adversary; a redeploy tightens or loosens one process's policy; 1 error reply | 544,119 | 8 s |
| `ap-m-bound` | ci | m-of-n with decisions signed over another call; one driver, three decisions | 3,287 | <1 s |
| `ap-one-resolve` | ci | 1-of-1 with an operator resolving halts (lease check, claim of the next attempt); 1 error reply, 1 crash | 3,857 | <1 s |
| `ap-one-resolve-minage` | ci | 1-of-1 with an operator resolving halts under `WithMinHaltAge` and the claim of the next attempt; 2 error replies | 48,356 | 2 s |
| `ap-fold-check` | ci | the #68 fix: a policy listing one approver twice is refused | 222 | <1 s |
| `ap-shared-key-check` | ci | F5's fix (#109): a policy whose approvers share a key is refused | 102 | <1 s |
| `ap-keysets-check` | ci | key sets that meet without being equal ({k1, k4} and {k2, k4}) are refused | 2,406 | <1 s |
| `ap-resolver-change` | ci | the resolver changes between the check and the count (a2 now accepts a1's key); two drivers, three decisions | 91,985 | 2 s |
| `ap-sod` | ci | separation of duties: 2 of 3 excluding the requester `a1`, whose key `h1` holds; two drivers in two processes record the tally concurrently while three decisions arrive (`h1` as `a1`, `h2`, `h3`); a redeploy may drop the exclusion on one process | 186,379 | 24 s |
| `ap-sod-fold` | ci | the requester `a3` is `a1` under the case rule (`FoldSame`); 1 of `a1`, `a2` excluding the requester; `h1` and `h2` sign | 209 | 1 s |
| `ap-sod-infeasible` | ci | 3 of 3 excluding the requester `a1`, one of them: the gate refuses the policy | 942 | 1 s |
| `ap-sod-no-requester` | ci | a policy that excludes the requester, on a run that records none: the gate refuses it | 102 | <1 s |
| `ap-sod-redeploy` | ci | separation of duties added by a redeploy: 2 of 3 without the exclusion, and one process's redeploy makes it exclude the requester `a1`; `h1` and `h2` approve; two drivers in two processes. A tally the old deployment records, `a1` counted, never lets a drive under the new one fire | 7,991 | 2 s |
| `ap-sod-chain` | ci | a delegated sub-run: its own requester is `a2`, the run above it was requested by `a1`; 1 of 3 excluding the requesters; `h1`, `h2` and `h3` sign, and only `h3` may count | 1,969 | 7 s |
| `ap-sod-anonymous-ancestor` | ci | a delegated sub-run under a root run that records no principal: the gate refuses the policy | 102 | 3 s |
| `ap-deadline-m-cross` | ci | `ap-m-cross` with a deadline: a passing tally and an expiry race for one record while decisions arrive and the deadline passes | 4,077,333 | 1 min |
| `ap-deadline-one-cross` | ci | `ap-one-cross` with a deadline: an `Approve` and the expiry race for the one decision record, and an `Approve` after the deadline is late | 579,434 | 10 s |
| `ap-cert` | ci | a certificate-bound approver: 2 of 3, `a1` decides under either of two leaves (a certificate reissued under a new key), `a2` with a bare key; a leaf may be revoked at any step; one driver, one crash (the restarted drive goes through the pre-execution check) | 21,962 | 5 s |
| `ap-cert-cross` | ci | the same in two processes: two drivers record the tally concurrently while a leaf is revoked, one crash | 1,440,306 | 1 min |
| `ap-cert-name` | ci | the decision relation: 1 of 3, decisions under two leaves, two decision times and two chains, and a junk record from an actor with no key; a genuine decision is never kept out and no decision is written twice | 518,540 | 25 s |
| `ap-cert-two-leaves`, `ap-cert-later-leaf`, `ap-cert-held` | ci | reachability, each expected to violate its probe: one approver has records under two leaves (`TwoLeavesNotReachable`); an approver's record under the second leaf counts while the first leaf's does not (`LaterLeafNotReachable`); the pre-execution check holds a call on a revoked leaf (`HeldOnRevokedNotReachable`) | 420 to 10,093 | 1 s |
| `ap-cert-replaced` | ci | reachability: after a counted decision's leaf is revoked and the call held, the approver decides again under a new leaf, the gate re-asks (the identity re-ask records the next generation) and the call runs on it (`ReplacementFiresNotReachable` violated) | 20,837 | 2 s |
| `taint-gate` | ci | taint: a 1-of-1 own gate and the escalation instance, two drivers in two processes, a redeploy may loosen the own gate, 2 + 2 decisions, 1 error reply, 1 crash; vacuity `TaintedFireNotReachable` | 466,783 | 1 min |
| `taint-gate-nogate` | ci | a tool with no gate of its own is still held for the escalation instance | 25,405 | 11 s |
| `taint-refuse` | ci | the Refuse policy: a tainted call is denied, never run (vacuity skipped: nothing fires; `taint-refuse-reach` shows the refusal) | 123,255 | 39 s |
| `taint-fire-reach`, `taint-refuse-reach` | ci | reachability: a tainted call fires once approved (`TaintedFireNotReachable` violated); under Refuse its denial is recorded (`TaintRefusedNotReachable` violated) | 22,253 / 893 | 18 s / 2 s |
| `deep-ap-m-same` | nightly | m-of-n, two drivers in one process, three decisions, a redeploy; 1 error reply | 5,252,508 | 6 min |

Regressions (a regression's state count is the states TLC explored until the violation, with one TLC worker, and varies with the worker count): `regress/ap-denial-not-final` (#70: a recorded denial honoured only while the tool
had a gate; `DenialFinal`, 12 states), `regress/ap-unbound-subject` (approval v2: a signature over
another call counted; `TallySound`, 14 states), `regress/ap-slot-per-approver` (approval v2: one
record per approver, so a forged record took the approver's place and the gate waited for
approvals already in; `NoStuckPause`, 8 states), `regress/ap-fold-dup` (#68: one person filled
two seats under two spellings of one id; `TallySound`, 14 states), `regress/ap-shared-key` (F5,
fixed in #109: two approvers on one key with neither the check nor the count looking at keys;
`TallySound`, 9 states), `regress/ap-set-equality` (key sets compared for equality, not overlap;
`TallySound`, 9 states), `regress/ap-no-count-exclusion` (the count seating what the check passed
after the resolver changed; `TallySound`, 10 states). `regress/ap-no-exec-recheck` (identity step 1: a recorded tally stands after a counted decision's leaf is revoked, and the call runs; `NoExecAfterKnownRevocation`, 16,105 states), `regress/ap-leaf-not-in-name` (the leaf out of a decision's journal name: a record that does not count keeps the approver's decision under the other leaf out; `NoSquat`, 179 states) and `regress/ap-chain-in-name` (the chain in the name: one decision written twice; `OneRecordPerDecision`, 622 states), `regress/ap-exec-bypass` (one path to the tool skips the pre-execution check, so the call runs on a recorded tally whose leaf is revoked: the ghost is the leaf's state at the call; `NoExecAfterKnownRevocation`, 18,383 states), `regress/ap-no-reask` (the hold does not supersede the recorded tally, so a replacement decision can never execute; `ReplacementSupersedes`, 9,177 states), `regress/ap-time-not-in-name` and `regress/ap-verdict-not-in-name` (the decision time, or the verdict, out of the name: a distinct decision refused as a duplicate; `NoSquat`, 526 and 370 states) are the counterexamples of the certificate-bound approver. `regress/ap-sod-no-exclusion` (the count ignoring the requester exclusion: the requester's
approval is seated; `SeparationOfDuties`, 125 states), `regress/ap-sod-exact-match` (the requester
compared with approver ids exactly, so another spelling of the requester's id counts;
`SeparationOfDuties`, 38 states), `regress/ap-sod-own-only` (only the sub-run's own requester
excluded, so the root run's requester approves the delegated call; `SeparationOfDuties`, 23
states), `regress/ap-sod-weak-tally-stands` (a recorded tally stands whatever the policy is now,
so the old deployment's tally, counting the requester, lets a drive under the excluding policy
fire; `SeparationOfDuties`, 5,382 states), `regress/ap-late-counts` (approval deadlines: a
decision recorded after the deadline counted; `LateNeverCounts`, about 36,000 states). Accepted: `limits/ap-resolver-change-denies`
(a change that makes two approvers share a key excludes both seats, and the gate can deny with
no denial recorded; `NoDenyWithoutDenials`, 8 states). Taint (each must fail with its property): `regress/no-esc-gate` (the escalation guard is missing: a tainted call runs on its own gate alone; `TaintedNeedsEscalation`), `regress/esc-replaces-own` (the "weaker of the two" rule: the escalation approval replaces the tool's own gate; `NoUnapprovedFire`), `regress/esc-subject-unbound` (an approval of the tool's own gate counts as the escalation decision, the two subjects not told apart; `TaintedNeedsEscalation`).

### Findings

- **F5 (fixed in #109): two approvers whose verifiers resolve to one key were two seats for one
  person.** `ApprovalPolicy.Validate` refused one approver under two spellings, but nothing
  compared keys: if `verifierFor` resolved a1 and a2 to the same key, its holder signed both
  decisions, and the tally passed with one person's approval (`regress/ap-shared-key`,
  `TallySound`). #109 gives `ApproverVerifier` its key identities; the gate refuses a policy whose
  approvers' key sets meet, and the count never seats a shared or keyless approver.

## Model 2: the bide protocol's claim rules

`protocol/Protocol.tla` checks the claim rules of a remote side-effect tool call under the bide
protocol (`docs/design/protocol.md`, #95, revision 2, section 18). It is a model of its own rather
than an addition inside model 1, so model 1's cost is unchanged; it restates the claim rules the
protocol needs (a fresh-id marker, first writer wins, numbered attempts, a not-started record voids
an attempt, ambiguous inserts).

- **Claim at assignment (I1).** The drive claims the call's next attempt when it assigns a
  delivery to a polling worker: a remote marker naming the delivery and the worker. An errored
  claim records its own not-started record.
- **Transport.** A task may be lost, delivered late, or duplicated to a second worker presenting
  the same delivery id.
- **Begin (I2).** A worker runs its handler only after `BeginTask` answered begun: the engine's RPC
  handler (beside the drive, not on its scheduler slot) checks the dispatch table and the claim
  id, inserts `attempt:begin:<marker>` naming the delivery and the worker's nonce, and answers
  from the stored record. A lost answer is retried with the same nonce.
- **Abandon (I3).** The drive abandons a delivery that lapsed or that its engine instance does not
  know: it inserts an abandon under the begin key, and writes the not-started record only when the
  stored begin record is an abandon (also when a crashed instance left the abandon without it).
  After `MaxAttempts` voided attempts it records `DELIVERY_EXHAUSTED`.
- **Outcomes.** Only the begun delivery completes; `unknown` is journaled; `not_started` from a
  delivery that has not begun abandons it and is rejected from one that has.
- **Engine and worker crashes.** An engine crash empties the dispatch table and cuts off the RPC
  in progress (the worker retries); a worker crash forgets its task (no SDK-side durability, I6).
- **Retry-safe calls (10.9).** No marker and no begin (pull): the drive dispatches a delivery,
  and again under the same once-key scope after a lapse, an unknown report or a refusal, up to
  `max_deliveries`; any delivery may complete. When the window closes with no outcome, a
  `read_only` call records `DELIVERY_EXHAUSTED` unless an unknown report is journaled, and an
  `idempotent` call halts (P2's rule). An idempotent tool's downstream deduplicates by once key, so
  one scope applies its effect once.
- **Resolution.** The halt's cause comes from the journal: an unknown report is `crashed`; a begun
  attempt with no report is `worker_lost`, resolvable only after the lost-worker floor, encoded as
  its assumption (the worker holding the begun delivery is done with it).

| Property | Kind | Statement |
|---|---|---|
| `AtMostOnce` | invariant | the effect fires at most once |
| `NotStartedExclusive` | invariant | no not-started record for a claim whose effect fired, with a voider other than the holder (the abandon) |
| `BeginExclusive` | invariant | at most one worker ever runs under one marker |
| `BeginIdempotent` | invariant | a live worker whose nonce the stored begin record holds is never answered false |
| `NoRunAfterAbandon` | invariant | no worker runs under a marker whose begin key holds an abandon |
| `NoLiveOverride` | invariant | a resolution never lands while a begun worker's handler runs |
| `ExhaustedTruthful` | invariant | `DELIVERY_EXHAUSTED` is recorded only when no effect ran (for a retry-safe call, no downstream effect) |
| `DownstreamOnce` | invariant | a retry-safe call's deliveries share one once-key scope, so its downstream effect applies once |
| `ResultStable` | action | the recorded outcome is never replaced |

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `remote-no-loss` | ci | two workers, two attempts, three deliveries; a duplicated task, an ambiguous insert (`remote-restart` has the lost task) | 386,374 | 5 s |
| `remote-restart` | ci | the same with an engine crash (a new instance, an empty dispatch table), no duplicate | 480,039 | 3 s |
| `remote-resolve-no-restart` | ci | a worker crash and an operator resolving halts, a lost task, no engine crash (`remote-restart` has one) | 444,429 | 5 s |
| `remote-safe-d2` | ci | a retry-safe call: two deliveries (one re-dispatch), a lost and a duplicated task, an ambiguous insert | 73,657 | 1 s |
| `remote` | nightly | two workers, two attempts, three deliveries; a lost and a duplicated task, an ambiguous insert | 1,667,049 | 8 s |
| `remote-resolve` | nightly | a worker crash and an operator resolving halts, with an engine crash | 2,899,879 | 12 s |
| `remote-safe` | nightly | a retry-safe call: three deliveries, a lost and a duplicated task, an ambiguous insert | 1,689,461 | 9 s |
| `deep-remote-safe` | nightly | a retry-safe call with an engine crash and a worker crash | 3,294,639 | 26 s |
| `deep-remote-safe-read-only` | nightly | a `read_only` retry-safe call (it may record `DELIVERY_EXHAUSTED`) | 3,555,285 | 1 min |
| `deep-remote-two` | nightly | every fault at the pull-request bounds together | 12,112,395 | 55 s |
| `deep-remote` | nightly | three attempts, four deliveries; a lost task, an ambiguous insert, an engine crash | 15,126,088 | 1 min |
| `deep-remote-a2` | nightly | two ambiguous replies and an engine crash | 1,473,772 | 7 s |

Section 18's `ci-remote` bounds (four attempts and two ambiguous replies with every other fault)
do not fit: three attempts with two ambiguous replies passed 215 million states without
converging.

Section 18's required failures, each a regression configuration: `inserted-flag-won` and
`inserted-flag-won-fire` (`BeginExclusive`, `AtMostOnce`), `delivery-id-only` and
`delivery-id-only-fire` (`BeginExclusive`, `AtMostOnce`), `not-started-from-begun`
(`AtMostOnce`), `byte-equal-won` (`BeginIdempotent`), `abandon-without-key`
(`NotStartedExclusive`), `caller-cause` (`NoLiveOverride`), all in `protocol/regress/`, with
`new-scope-per-delivery` (the maintainer decision behind 10.9: a new scope per re-dispatch lets a
deduplicating downstream apply the effect twice; `DownstreamOnce`).

Finding P1 (`protocol/regress/begin-check-before-read`, fixed in #95's text as 10.4 step 0):
revision 2's `BeginTask` checked the dispatch table before it read the stored begin record. A
worker whose begin landed and whose answer was lost retried with its nonce after the delivery's
lease lapsed or the engine restarted, was refused (`unknown_delivery`), and never ran: the call
halted `worker_lost` for an effect that never started (`BeginIdempotent`). The fix: a begin the
stored record already holds for this delivery and nonce is answered true before the dispatch-table
checks, which then apply only to a first begin.

Finding P2 (`protocol/regress/lost-is-exhausted`, fixed in #95's text, 10.9 and 6.3): revision 2
recorded `DELIVERY_EXHAUSTED` for a retry-safe call whose deliveries were only lost. A lost
delivery may have run its handler (its lease lapsed while the worker ran, or the worker died or its
report was lost after the downstream effect), and a refusal proves nothing either, since a
duplicate of the refused delivery may run. The error told the model the effect did not happen, its
next call ran under a new once-key scope, and a deduplicating downstream applied the effect twice
(`ExhaustedTruthful`, 10 states). The maintainer's rule: `DELIVERY_EXHAUSTED` only for `read_only`
tools (`limits/read-only-exhausted` shows it is recorded), and an `idempotent` call halts.

Not modelled yet: the call deadline as a clock (the window is `max_deliveries` here), push
delivery's signature and endpoint rules, and approvals over the protocol (model 1b checks the
gate).

## Model 7: flow semantics

`flows/Flows.tla` checks a lowered plan flow (P5b, #103): every node runs as an `agent.Journal.Step`
under its node key, so this model abstracts the Step's claim to one marker (first writer wins; a
drive that finds a marker with no result halts until the halt is resolved) and leaves the claim
protocol itself to model 1. Nodes are Steps since P5b: flows no longer claim through
`ClaimAttempt` on one key (the `Kind = "flow"` configurations of model 1 keep the old rule as a
record of it).

The flow is one small graph with every routing shape: an entry `E`; a Switch over `E` to a
bounded loop (head `H`, switched node `S`, whose Switch loops back to `H` or exits to `T`) or to
`Q`; `H`'s body runs a nested Step `N`. Node outputs are 0 or 1, chosen by the body; the
predicates are pure over the recorded value. Two drivers, crashes, ambiguous replies, and an
operator resolving node halts through `Flow.ResolveHalt` (of this flow, or of another flow or
digest) run around it.

Nodes in `Gated` carry an approval gate (`Need` of `Approvers`), held before the node's Step under
the node's key, per iteration in the loop: a recorded terminal tally decides, or the drive counts the
approvers' decisions and records a terminal tally (first writer wins), or pauses and is driven again.
Approvers decide at any time, whether a driver runs, is paused or is down; the gate records its
request before it counts, and a decision recorded before that request (possible only as a record
written directly, since `Approve` and `SubmitDecision` refuse it; modelled with `Early`) is never
counted and is final for that approver, whose identical decision afterwards has its name. Each approver's
decision here is their first valid one; model 1b checks the counting rule over signed, possibly
invalid records, and that a counted signature binds the request's input is checked by Go tests
(`plan/gate_test.go`), not by this model.

Taint (the design [flow-taint](../../docs/design/flow-taint.md), A2 to A5b; the enforcement, nested flows, the sink for taint coming up and `SeparateApprovers` are built). The same
module models it: a run records its declarations in `run:start` (the policy, the exempt nodes, the
declared sources: `rdecl`, first writer wins) and each drive, which may be run under other
declarations (`DeclNames`: no policy, Gate, Refuse, dropped sources, an added exemption), compares
its own with the recorded ones exactly and is refused on any difference (a weaker policy included).
A node's read set is a fold of the journal in the journal's order (`ord`, `jn`): the declared sources
with a result earlier than the node's own record (or any, while it has none), the `taint-mark`
records of other nodes (a child agent's mark sink, `MarkNodes`), and the flow input if declared
untrusted; a node that is both source and side effect does not read itself. A side-effecting,
non-exempt node with a non-empty read set, under a policy, first records a gate-reason (`grec`); under
Refuse it is then refused, on every drive, with no node record, no attempt and no request; else it
passes its own gate (if it has one) and then the second gate instance
`node:[iter:n:]name:taint` (`treq`, `tdec`, `ttally`, per iteration, `TNeed` of the approvers), before
its attempt claim. With `Separate` (`TaintPolicy.SeparateApprovers`) the instance does not count the
approvers the own gate's terminal tally counted (`ncnt`), and when too few are left it is a terminal
denial. All of it is off (no new state) when `Sources`, `MarkNodes` and the policy are empty, so the
configurations above are unchanged. Tracked nodes (not read-only) are the ones that claim an attempt
(`SideEffects`) and the idempotent ones (`Idempotent`: retry-safe, no claim, so the body is checked
directly, `TaintGateHeld`, `PreExecHeld` and `GateReasonFirst` at `NBody`). PreExec is modelled
(`TPre`, with `Revocable`): the node gate's approval and the instance's approval can each be revoked
(`Revoke`, once each, at any time) after the gates pass, and the PreExec of each, just before the claim
or body, stops the node. It does not run on a replay of a recorded result, and a revocation after it and
before the claim is not caught (the window the Go code has too).

Inherited taint (3m2, option B of C1: nested and inherited flows mirror agents). With `Inherited` the flow is a
node of a tainted parent: the marks the parent passes (its node's read set at the gating position) are an input
of the fold, recorded in `run:start` with the declarations (`rinh`, first writer wins) and held when a recovery
pass later drives the flow directly, without the parent (`gi`). A policyless declaration under inherited marks in
a flow with any tracked node is ErrConfig at Begin, before any record (`PolicylessBlock`), and, as defence in depth, a tracked node is refused at
its own gating like Refuse (`InhPolicyless`; Safety is in no digest); a flow with no tracked node runs. With `Parent` the parent's side is modelled: the mark sink (`NSink`, after the node's record, and again
in `NGet` on every drive for a node that is already recorded) writes the parent node's `taint-mark` record
(`pm`) for each own mark of the child (a declared source's result, a mark of a child's child); the parent node's
result (`PEnd`) is recorded after the flow completed, or by `Flow.ResolveHalt` of the halted node, which folds
the marks (`ParentMarksUp`). The parent's later tracked node X (`PGate`, `PX`) folds `pm` into its read set, so
the child's mark makes X need its taint instance, and X is never claimed ungated while the child's own marks held
when the parent node's result was recorded (`ParentGated`); the sink mutants fail this, not only the bookkeeping.
The marks sent up are the child's own only (`NoEcho`: the inherited marks are not echoed up).

Not modelled for inherited taint (owner: the Go pull request named):

| Item | Why | Go test it must contain |
|---|---|---|
| which marks (names) are passed, and the canonical list (one per source, first ref kept, so the list passed down does not grow with depth) | the model has presence only, no list | 3c-2, built: `TestFlowTaint_TheInheritedListDoesNotGrowDownAChain` (a flow -> node -> flow -> node run: one entry per source at every depth, the first ref kept) and `TestCanonicalInherited_ChainDoesNotGrow` |
| a drive carrying a different non-empty list than the recorded one | no list identity | 3c-2, built: `TestFlowTaintEnter_HoldsTheInheritedMarks` and `TestFlowTaint_ANestedFlowWithItsOwnPolicyInheritsTheMarks` (that drive is ErrConfig) |
| `ResolveHalt` refusing until the sink is drained | the fold is modelled instead | 3c-3, built: `TestFlowTaintSink_AResolveHaltOfTheParentNodeFoldsTheChildsMarks`, `TestFlowTaintSink_AResolveHaltFoldsOnlyTheChildrenOfItsNode` (the fold, not a refusal) |
| the sink sends marks the child learned as the child's own marks; transitivity up a chain depends on that | the model has one level | 3c-3, built: `TestFlowTaintSink_APolicylessChildSendsUpWhatItsOwnChildBroughtUp` (a mark learned by a grandchild reaches the root through the child's own record), `TestFlowTaintSink_AResolveHaltFoldsTheMarksOfGrandchildren` |
| a parent node after the child is gated through the sink record | modelled as above (`ParentGated`) | 3c-3, built: `TestFlowTaintSink_AChildsMarkGatesTheParentsNextNode`, `TestFlowTaintSink_ACrashBetweenTheChildsRecordAndTheSinkLosesNothing`, `TestFlowTaintSink_AResolveHaltOfTheParentNodeFoldsTheChildsMarks`, `TestFlowTaintSink_AChildFinishedWithoutItsParentStillSends` |
| the child's link (`taint-child:`) in the parent's journal, which the fold follows, and a nested run having to use its parent's journal | the model knows which run is the child, and has one journal | 3c-3, built: `TestFlowTaintSink_AChildInAnotherJournalIsRefused`, `TestLinkChild_HoldsTheChildToTheSinksJournal`, `TestFoldChildMarks_FollowsLinksReadsEveryRecordAndIsBounded` |
| the sink for a run that finished (the model's `NGet` replays every node; a finished run is not replayed node by node) | the model has no early return for a finished run | 3c-3, built: `TestFlowTaintSink_AChildFinishedWithoutItsParentStillSends` |
| the marks sent are the child's own, not the inherited ones (`NoEcho`) | modelled as presence; the Go test names the sources | 3c-3, built: `TestFlowTaintSink_TheChildSendsItsOwnMarksNotTheOnesItInherited` |
| marks crossing engine kinds: an agent a node's body runs (hands its own marks up before the node's record), and a flow run as an agent's tool (marks the tool result `subflow:<tool>`) | the model has flow children only | 3c-3, built: `TestFlowTaintSink_AnAgentTheBodyRunsBringsItsMarksUp`, `..._ACrashBetweenTheAgentsMarksAndTheNodesRecordLosesNothing`, `..._AnAgentInAnotherJournalStillBringsItsMarksUp`, `..._AFlowRunAsAToolMarksTheResult` |
| `ResolveHalt` of a node that drove an agent records `subagent:<node name>` (an over-taint) | the agent's marks are not in the journal | 3c-3, built: `TestFlowTaintSink_AResolveHaltOfANodeThatDroveAnAgentMarksItSubagent` |

Not modelled, and the Go tests that cover it (3d, built). `SeparateReverse` is modelled (`GRetally`, `OwnGateStable`, below):

| Item | Property | Go test its owner pull request must contain |
|---|---|---|
| `SeparateReverse` (A5b), the Go side | a recorded pass of the own gate is never superseded because of the instance | 3d, built: `TestTallyGate_AnInstanceNeverWritesTheOwnGatesRecords` (the instance, a pass or a denial, leaves every record of the own gate as it was), `TestTally_AnInstanceExcludesTheApproversTheOwnGateCounted` |
| Build's disjoint approver sets (A2 layer 1) | for every tool or node that can be escalated and has an own gate, the approver ID sets of the effective own gate and of the policy Gate are disjoint, else ErrConfig | 3d, built: `TestNew_SeparateApproversChecksEachEscalatedToolsOwnGate`, `TestSeparateApprovers_BuildChecksTheNodesOwnGates` (over `effectiveGates` for a tool, over the node's approval for a flow; naming the tool or node and the shared IDs) |
| `CountsUnsigned` (A5b) | with `SeparateApprovers` set, a `SingleApproval` own gate or policy Gate is ErrConfig | 3d, built: `TestTaintPolicy_SeparateApproversNeedsAnMofNGate` (a single or Refuse policy), and the single-own-gate cases of the two tests above |
| `VerifierIgnoresExclusion` (A5b) | `VerifyApprovals` recounts the instance with the same exclusion | 3d, built: `TestVerifyApprovals_ExcludesTheApproversTheOwnGateCounted`, `TestVerifyApprovals_SeparationIsHeldBothWays`, `TestVerifyApprovals_TheExcludedSetMustMatchTheTallys` (an unseparated gate fails under a policy that separates) |

Also not modelled: the decision-key parsers and consumers (A2, A4), Conform's replay (A3), and part B's
static analysis (built for bide check; a Go matter). The instance has no early decisions (a decision recorded before its request), so the
decision-after-request ordering for the instance is covered by the Go tests of the instance
(3c, built), as is every other Go-side property of the key parsers.

<!-- modelsync: map flows -->
| Label | Go |
|---|---|
| `Begin`, `BeginStart` | `journalhook.Begin`: `run:start`, or a recorded `run:complete` |
| `Node` (`NGet`, `NClaim`, `NBody`, `NNested`, `NRecord`) | `runNode` through `journalhook.Step`: the node key `node:[iter:<i>:]<name>`, its Step claim, the body, a Step the body runs (`node:iter:<i>:H:step:N`), the result |
| `Choose` (`CDo`, `CRoute`) | `chooseArmKeyed`: `switch:<over>` or `switch:iter:<i>:<over>` |
| `LoopH`, `AfterH`, `RunS`, `AfterS`, `ChooseS`, `AfterChooseS` | `runLoop`, with its `lp.max` bound (a runaway-loop error) |
| `Complete` | `journalhook.Complete`: `run:complete` with the terminal's output |
| `RPick`, `RWrite` | `Flow.ResolveHalt`: a node of this flow with a live attempt and no result, in a run of this flow and digest (`checkRunOfFlow`), then `agent.ResolveHalt` |
| `GRead` | `runGate` through `journalhook.Gate` to `flowGate`: the gate's recorded outcome (`approval-tally:<node key>`, or `Approve`'s record if it follows the request); else the request (`approval-request:<node key>`) |
| `GCount` | `flowGate`'s count (`tallyGate` over the records after the request, `TallyApprovals`): a terminal tally is recorded before the node runs, else the drive pauses (`*agent.ApprovalPending`) |
| `GPause` | `runGate`: a denying tally stops the run (`ErrApprovalDenied`); a passing one lets the node's Step run |
| `TRefuse` | `flowTaintNode` (through `journalhook.FlowTaintNodeHook`, called by `runGate` before any gate): the refusal, after it writes the gate-reason record (insert-once, `refused`): no node record, attempt marker or approval request; `runGate` returns it as `plan.ErrTaintRefused` |
| `TGate` | `runGate`: the second gate instance `node:[iter:<n>:]<name>:taint` (`escalation.NodeInstance`), evaluated by `evalGate` through `journalhook.Gate` after the node's own gate and before the attempt claim: its request |
| `TCount` | `flowGate`'s count for the instance subject (the same code as `GCount`, over the instance's own decisions after its request): a terminal tally, or a pause; the exclusion of the approvers the own gate counted under `SeparateApprovers`, and the denial when too few are left, are modelled with `Separate` (`ncnt`); the Go side is `siblingCounted` (agent/approval.go) |
| `TPause` | `runGate`/`evalGate`: a denying instance tally stops the run (`plan.ErrApprovalDenied`); a passing one goes to the PreExecs |
| `TPre` | `runGate`'s `preExec` (`journalhook.PreExec`) of the node gate and then of the instance, immediately before the node's Step: a certificate revoked after approval stops the node before the claim; a node whose result is recorded replays and runs no check |
| `GRetally` | `supersededForSoD` (agent/toolexec.go, used by `tallyGateOnce` and `countGate`): the one way a recorded pass of a gate is counted again, under `ExcludePrincipal` (a passed tally recorded before the policy excluded the requester). The escalation instance of a call or node reads the own gate's terminal tally and writes none of its records (`siblingCounted`, `TestTallyGate_AnInstanceNeverWritesTheOwnGatesRecords`), so it never causes a re-tally; the model has no principal, so there the re-tally has no cause but the instance, and the legitimate supersede is not modelled |
| `NSink` | `sendMarks` (plan/sink.go) through `journalhook.FlowTaintSink` to `flowTaintSink` (agent/flow_taint_sink.go), called by `runNode`'s callers after the node's record, again whenever a drive replays a recorded node, and for a run that finished: the insert-once `taint-mark:<parent node key>:<source>` record in the parent's journal for each own mark of the run (`ownMarkSources`: the sources the node declares once its result is recorded, and the marks its own children brought up; never the inherited ones) |
| `PEnd` | `foldChildMarks`, called by `resolveHalt` (agent/halt.go; `agent.ResolveHalt` and so `Flow.ResolveHalt`), after its checks and its claim of the next attempt and before it records the operator's result, for a plan node's key: the marks of the runs linked to the node (`taint-child:<node key>:<run ID>`, written when the nested run began) and, from their journals, of their children, go into the run's journal as the node's marks. A node that completes normally has its child's marks already (`NSink` ran inside its body) |
| `PGate` | `flowReadSet` (agent/flow_taint.go), called by `flowTaintNode` for the parent's later tracked node: the `taint-mark` records of other nodes before it are marks of the read set, with the ref `child:<node key>`; a node's own children's marks are not read by the node |
| `PX` | `runGate` (plan/gate.go): the node's escalation gate, or its refusal, is settled before `runNode`'s Step claims the attempt, so the claim is never reached ungated while the child's marks held |
| `ADecide` | `agent.SubmitDecision` (or `agent.Approve`; in a flow's run both refuse a node key with no request, `flowDecision`, and report one whose name an earlier record holds, `staleDecision`): an approver's decision on a gate, recorded whether a driver runs or not; an early one (with `Early`) stands for a record written directly, and the approver may decide again after the request |

| Property | Kind | Statement |
|---|---|---|
| `AtMostOncePerIteration` | invariant | a node that is not retry-safe fires at most once per iteration key |
| `NestedOncePerIteration` | invariant | the nested Step fires at most once per iteration, and every iteration a driver recorded ran it |
| `Conform` | invariant | the journal holds a declared path: every recorded result and choice is on the path the recorded choices take, each choice follows its predicate over the recorded value, and `run:complete` holds the reached terminal's output |
| `RoutesFollowDeclared` | invariant | every route a driver took followed the predicate over its own iteration's recorded value |
| `ResultsTyped` | invariant | every recorded node output is one this flow's node types read |
| `GateHeld` | invariant | a gated node's body never runs with fewer than `Need` approvals recorded for its key (its iteration's, in the loop) |
| `GatedResults` | invariant | a gated node's result is recorded, by a driver or by the resolver, only for a key with `Need` approvals |
| `TallySound` | invariant | a recorded pass has `Need` approvals; a recorded deny can never reach them |
| `Completes` | liveness | a run whose drives do not halt completes, is denied at a gate, is refused (Refuse), or stops on the loop bound |
| `TaintGateHeld` | invariant | no side-effecting node attempt is claimed after a source read (a non-empty read set, by what the journal holds then) unless its second gate instance passed or the node is exempt, under a policy; across crashes, error replies, drivers and resumes |
| `ResumeExact` | invariant | no node body runs under declarations other than the ones `run:start` recorded: a drive under others is refused first |
| `TaintTallySound` | invariant | a recorded instance tally rests on the instance's own decisions (the node gate's do not count for it): a pass has `TNeed` approvals, a deny leaves too few approvers |
| `SeparateHeld` | invariant | with `SeparateApprovers`, a passing instance has `TNeed` approvals from approvers the own gate's terminal tally did not count |
| `PreExecHeld` | invariant | no PreExec ignored a revocation it saw: an approved attempt (own gate or instance) follows a PreExec that saw no revocation of that approval |
| `ReplayNeverBlocked` | invariant | no PreExec refuses a node whose result is recorded (replays are not blocked); `ReplayAfterRevokeNotReachable` is its vacuity check |
| `GateReasonFirst` | invariant | a tainted side-effecting node's attempt is claimed only after its gate-reason record (and so a refusal) is journaled |
| `InheritedPolicylessRefused` | invariant | a flow started under a tainted parent, whose declaration has no policy and which has a tracked node, never starts: it is refused at Begin before any record |
| `InheritedPolicylessNoTracked` | invariant | and no tracked node of a run under inherited marks and a policyless declaration ever runs (read-only flows run) |
| `ParentMarksUp` | invariant | the parent node's result is recorded only with every own mark of the child already in the parent's journal: the sink runs on every drive, replay included, and `ResolveHalt` of the parent node folds the marks |
| `ParentGated` | invariant | a parent node after the child is not claimed ungated while the child's own marks held when the parent node's result was recorded (its fold reads the sink's record) |
| `OwnGateStable` | invariant | with `SeparateApprovers`, a recorded pass of the own gate is never superseded by a re-tally because of the instance (no circular exclusion: the instance excludes the approvers the own gate counted, and the own gate does not exclude the instance's deciders). The legitimate supersede through `ExcludePrincipal` is outside the model; the property is that the instance never causes one |
| `NoEcho` | invariant | only the child's own marks go up; the inherited ones, which the parent passed down, are not sent back (list growth along a chain is not modelled: there is no list) |
| `RefusedClean` | invariant | a refused node has a gate-reason record and no node record, no attempt, no approval request |

`Conform` here is the property the journal must have, not `plan.Conform` itself: the model shows
every journal the drivers and the resolver can produce is a declared path, which is what
`plan.Conform` checks in Go.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `flow-two-a0` | ci | two drivers; `E`, `H`, `T` side effects; 1 crash, no error reply (`flow-resolve` and `flow-all-side-resolve` have one) | 550,613 | 5 s |
| `flow-resolve` | ci | one driver and the resolver (this flow, or another); 1 error reply, 1 crash | 171,696 | 1 s |
| `flow-all-side-resolve` | ci | every node a side effect, one driver, the resolver | 289,192 | 2 s |
| `flow-live` | ci | `Completes`, one driver; 1 error reply, 1 crash | 7,820 | <1 s |
| `flow-gate` | ci | gates on `H` (per iteration) and `T`, 2 of 2; one driver, the resolver; 1 crash | 2,575,445 | 7 min (1 worker, beside other runs) |
| `flow-gate-live` | ci | `Completes` with gates on `H` and `T`, 2 of 2, no early decisions; one driver; 1 error reply, 1 crash | 25,806 | 6 s |
| `flow-gate-early` | ci | `Completes` and every safety property with a gate on `T`, 2 of 2, early decisions possible (each approver signs again after the request); one driver, no faults | 7,218 | 18 s |
| `flow-taint-gate` | ci | E is a source: H (both iterations) and T need the instance, 2 of 2; one driver, 1 crash | 10,930 | 2 s |
| `flow-taint-loop` | ci | S, in the loop, is a source: H in iteration 1 and T read it, H in iteration 0 does not; one driver, 1 crash | 52,262 | 3 s |
| `flow-taint-refuse` | ci | Refuse: T is refused on every drive, the Q route completes; one driver, 1 error reply, 1 crash | 5,389 | 1 s |
| `flow-taint-resume` | ci | a run started under Gate is driven again under no policy, dropped sources or an added exemption (refused), or under the recorded ones; 1 crash | 360,808 | 27 s |
| `flow-taint-marks` | ci | no declared source, a child of H learns a taint mark; one driver, 1 crash | 110,612 | 6 s |
| `flow-taint-separate` | ci | `SeparateApprovers`: T has its own gate (1 of 2) and the instance excludes the approvers it counted, or is denied when none is left; 1 crash | 116,854 | 11 s |
| `flow-taint-preexec` | ci | PreExec: T is tainted, has its own gate and the instance; the node gate's or the instance's approval can be revoked at any time after the gates pass (a crash between the tally and the claim included); 1 crash | 455,959 | 21 s |
| `flow-taint-idempotent` | ci | idempotent nodes `H` and `T` (retry-safe, no claim, not read-only) read the source `E` and need the instance before their body; 1 crash | 216,730 | 16 s |
| `flow-taint-inherit` | ci | the flow runs under inherited marks: every tracked node needs the instance with no declared source; a recovery pass may drive it directly; 1 crash | 11,915 | 1 s |
| `flow-taint-inherit-policyless` | ci | an inherited, policyless declaration with a tracked node: refused at Begin before any record, every drive | 8 | <1 s |
| `flow-taint-inherit-policyless-reach` | ci | reachability: that refusal happens | violated at depth 3 | <1 s |
| `flow-taint-inherit-readonly` | ci | an inherited, policyless flow with no tracked node runs | 3,376 | <1 s |
| `flow-taint-inherit-readonly-reach` | ci | reachability: the read-only flow completes | violated; the depth of the trace depends on the worker count (21 with the one worker CI uses) | <1 s |
| `flow-taint-up` | ci | the child's own mark (S) goes up; the parent node's result needs it, also when the halted node is resolved; a later tracked node of the parent is gated by it; 1 crash, 1 error reply | 1,334,199 | 1 min |
| `flow-taint-chain` | ci | inherited marks and an own source: only the own mark goes up, the inherited marks are not echoed up; 1 crash | 97,482 | 7 s |
| `flow-two` | nightly | two drivers; `E`, `H`, `T` side effects; 1 error reply, 1 crash | 2,125,920 | 23 s |
| `deep-flow-all-side` | nightly | every node a side effect, two drivers | 7,165,894 | 8 min (2 workers, beside other runs) |
| `deep-flow-resolve` | nightly | two drivers and the resolver, 1 crash | 20,510,386 | 22 min (2 workers, beside other runs) |
| `deep-flow-live` | nightly | `Completes`, two drivers | 4,251,812 | 17 min (2 workers, beside other runs) |
| `deep-flow-iter3` | nightly | three loop iterations, two drivers | 13,797,768 | 15 min (2 workers, beside other runs) |
| `deep-flow-gate` | nightly | a gate on `T`, 1 of 2; two drivers, 1 crash | 15,558,240 | 13 min (4 workers, beside other runs) |
| `deep-flow-gate-loop` | nightly | a gate on the loop head `H`, 1 of 2, per iteration; two drivers, 1 crash | 30,611,040 | 16 min (3 workers, beside other runs) |
| `deep-flow-gate-faults` | nightly | `flow-gate` with 1 error reply | 9,573,096 | 7 min (2 workers, beside other runs) |

Regressions (each must fail with its property): `flows/regress/gate-missing` (a gated node run
with no gate check, as the runtime would have before flows enforced gates had `Build` not refused
them; `GateHeld`), `flows/regress/gate-unscoped` (a gate in a loop keyed per node, not per
iteration, so the first iteration's tally lets the second run unapproved; `GateHeld`),
`flows/regress/gate-request-order` (#195 review: a decision recorded before the gate's request was
counted, so a node ran on an approval never made on its input; `GateHeld`). A decision written
directly before the request never counts, and since `bide.approval.v3` it does not take its
approver's seat: the approver signs again at a new `decided_at`, a new record after the request,
which counts (`ADecide`). `flows/flow-gate-early` (a ci configuration, 2 of 2 with early decisions
possible) checks that such a gate passes and the run completes (`Completes`) with every safety
property; it replaces the limit `flows/limits/gate-early-stuck`, which stated the v2 behavior (the
gate could never pass). Further regressions:
`flows/regress/nested-unscoped` (#103 review F7:
a Step a loop body ran had one key for every iteration, so later iterations replayed the first;
`NestedOncePerIteration`, 38 states), `flows/regress/loop-switch-unscoped` (a guard: the loop
Switch's choice journaled once for all iterations; `RoutesFollowDeclared`, 46 states),
`flows/regress/resolve-any-node` (#103 review F3: a resolution recorded a node that never halted,
off the taken path; `Conform`, 6 states), `flows/regress/resolve-any-flow` (#103 re-review F4: a
resolution through another flow or digest recorded a value this flow cannot read;
`ResultsTyped`, 13 states).

Taint regressions (design mutants, each must fail with its property, in a few seconds with the default
workers; the taint design was written before the code, so none is a found bug): `flows/regress/taint-no-gate` (no second
gate instance; `TaintGateHeld`), `taint-gate-unscoped` (the instance keyed per node, not per iteration;
`TaintGateHeld`), `taint-reuse` (the node gate's decisions count for the instance; `TaintTallySound`),
`taint-readset-resume-empty` (the read set kept in the drive's memory, lost on resume; `TaintGateHeld`),
`taint-readset-order` (a source after the node counts and an earlier one does not; `TaintGateHeld`),
`taint-readset-iteration` (iteration k forgets iterations below k; `TaintGateHeld`), `taint-mark-ignored`
(the fold ignores the taint-mark records; `TaintGateHeld`), `taint-refuse-as-skip` (a refusal recorded as a
skip; `RefusedClean`), `taint-refuse-not-durable` (a recorded refusal read as a decision made, so the next
drive runs the node; `TaintGateHeld`), `taint-resume-no-compare` (no comparison of the recorded
declarations; `ResumeExact`), `taint-reuses-node-decider` (`SeparateApprovers` ignored; `SeparateHeld`), `taint-separate-reverse` (the reverse exclusion: the own gate's re-tally also excludes the instance's deciders, so a person who decided both flips an already-passed own gate after the node ran; `OwnGateStable`),
`taint-no-preexec` (no PreExec, so a revoked approval does not stop the node; `PreExecHeld`),
`taint-preexec-ignores-revocation` (the PreExec's result ignored; `PreExecHeld`),
`taint-preexec-own-only` (only the node gate's approval is checked, the instance's revoked approval does
not stop the node; `PreExecHeld`), `taint-run-before-refusal` (a node claimed with no gate-reason or
refusal journaled first; `GateReasonFirst`), `taint-preexec-on-replay` (the PreExec runs before the replay check, so a recorded node is refused once its approval is revoked; `ReplayNeverBlocked`) `taint-idempotent-ungated`, `taint-sink-not-replayed` (the sink runs only when the child records a mark, so a crash between the record and the sink loses it and the parent's later node runs ungated; `ParentGated`), `taint-resolve-drops-marks` (`ResolveHalt` of the parent node does not fold the marks; `ParentGated`), `taint-inherited-as-clean` (the inherited marks are not in the read set; `TaintGateHeld`), `taint-inherited-not-held` (the marks taken from the drive's context, lost when a recovery pass drives the flow; `TaintGateHeld`), `taint-policyless-inherit-runs` (no Begin refusal; `InheritedPolicylessRefused`) and `taint-policyless-inherit-tracked` (neither it nor the node's own refusal; `InheritedPolicylessNoTracked`) and `taint-echo-inherited` (the inherited marks go up as well; `NoEcho`) (an idempotent node, with no
claim, is not tracked and runs its body after a source read; `TaintGateHeld`).

Not modelled here: the flow input's canonical comparison (#103 F2, a Go encoding question), the
run ID check (F6), and joins (a Join is ordinary sequential Step under topological order).

## Model 8: spend accounting

`spend/Spend.tla` checks that the journal holds every billed model request exactly once (P9,
#104). Every request bills one unit. A turn's primary request is its answer; an extra request (a
hedge loser, a retried attempt) ends before the turn's record is built (its usage is the
record's discarded usage), or stays in flight and ends later (the next turn's record takes it, or
the drive's end journals it as late spend), or ignores its cancellation past the drive's bounded
wait. Drivers are in separate processes; faults are failed model calls, ambiguous writes, a failed
read of a turn's record after its write errored, crashes, and requests outliving the wait.

<!-- modelsync: no-code spend Crash -->
<!-- modelsync: map spend -->
| Label | Go |
|---|---|
| `Open`, `SettlePending` | `Agent.runLoop`'s Load and `settlePending` (spend a drive of this process could not journal, decided from the journal) |
| `Turn`, `Call` | a model turn: `chain.call` through the spend meter; `meter.take()` into the record's `DiscardedUsage` |
| `Insert`, `Recorded` | `store.Do` of `@llm/<n>` and `recorded` (another driver's record: this drive's spend is late) |
| `FailPath`, `FailLookup`, `FailSpend` | the failed turn: `waitEnd`, `lookup` of the record, `keepSpend`, `@spend/<id>` |
| `Leave`, `LeaveLate`, `End`, `EndLate` | `settle`: the bounded wait and `@spend-late/<id>` |
| `Complete` | `run:complete` |
| `RequestEnds`, `EndsAfterReturn` | a request in flight ends; one that outlived a drive that did not wait for it |
| `Crash(d)` | the process dies: its meter, requests in flight and kept spend are gone |

| Property | Kind | Statement |
|---|---|---|
| `NoDoubleCount` | invariant | the journal's spend never exceeds the billed spend |
| `SpendExact` | invariant | once every drive is done and nothing is in flight, the journal holds every billed unit, except what a documented limit lost (a crash, a request that outlived the wait) and what a process still keeps for a drive that will not come |
| `ResultSpend` | invariant | a drive's `Result.Spend` never exceeds the journal's spend, and with one driver it equals it |

`Replay`'s spend is the journal's (it reads the same records, and carries late spend to the turn
before it or the first turn), so `SpendExact` is its property too.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `spend-one` | ci | one driver, two turns, every fault | 38,921 | <1 s |
| `spend-two-no-crash` | ci | two drivers (no lease): both may answer a turn; one extra request, a failed call, an ambiguous write, no crash (`spend-one` has one) | 266,288 | 2 s |
| `spend-two` | nightly | the same with a crash | 1,789,459 | 6 s |
| `deep-spend-two` | nightly | two drivers, every fault | 18,110,591 | 1 min |

Regressions: `spend/regress/shared-late-key` (#104 re-review suspicion (a): late spend keyed by a
sequence number each drive counted itself, so two drivers wrote one key and the second's spend
was lost; `SpendExact`, 25 states), `spend/regress/lost-turn-not-late` (the same review: a driver
whose `@llm/<n>` insert lost to another driver's record dropped its requests' spend;
`SpendExact`, 29 states), `spend/regress/no-landed-lookup` (#104 review F4: a turn whose record
write errored journaled its spend as a failed call's though the record had landed;
`NoDoubleCount`, 26 states), `spend/regress/no-settle` (#104 review F3: a run ended without
waiting for requests in flight; `SpendExact`, 17 states).

Not modelled: two drivers' records equal in every journaled field (KNOWN-LIMITATIONS: taken as
each driver's own), `OnAnswer` and `Cost`, and the token budget's stop (it reads the same
totals).

## Model 9: the tool-call state machine

`toolcall/ToolCall.tla` checks how one turn's tool calls are run, decided and recorded (redesign
P12, #117): the call state and began word, the base handler entered any number of times, the
middleware around it, the errgroup of sibling calls, and what the journal gets for each outcome.
It is a model of its own; the claim protocol under it is model 1's, so a claim here either
succeeds or its process crashes.

### What is modelled

- **One chain per call per drive.** The call state (`open`, `reached`, `refused`, `closed`,
  `refusedClosed`, the last three terminal) and the began word (`none`, `yes`, `sealed`), each
  changed only by CAS: `enterTool`, the refusals, `closeCall` and the loop's seal when the chain
  returns, `beginCall` immediately before `t.Call`.
- **The base handler**, entered by up to two invocations per call at once: a synchronous `next`,
  a retry, a renamed call (refused), and a `next` left running in a goroutine, which may outlive
  the chain and the drive (it keeps a frozen view of its closed chain; its context is done once
  `callTool` returned with a timeout, or the errgroup ended). Its steps: the checks and
  `enterTool` (`ctxDone`, `toolhook.CallGuard`), the saga's accepted-arguments write
  (`journalAcceptedArgs`, which can fail, commit after an error, or be cut off; for a retry-safe
  step that changes state it is also the "may have begun" record, T3), `beginCall` (which also
  answers a second invocation of a side effect "already ran", and refuses once the chain has
  returned, T5), and the tool, which fires its effect or not and returns a result, its own error, an unknown
  outcome, a context error, or `toolhook.Unrecorded` (a delegation under the wrong authority).
- **A refusal before `beginCall`** (`MaxRefuse`, `IRefuse`). Between the saga-arguments write and
  `beginCall` the handler has enforcement points that may refuse the call: the amount caps of
  section 6 of the [untrusted content and amount caps](../../docs/design/untrusted-content-and-amount-caps.md)
  note (`enforceCaps`, `reserveCaps`), a taint policy's Refuse. A refused invocation returns a
  known failure, the call stays `reached` (it does not use `refuse()`), the loop seals the began
  word and counts it as not called, and the failure is recorded; the tool is never begun by that
  invocation (`RefusedNeverBegan` is per invocation: a later invocation of the same call may begin it,
  and `NoDoubleFire` bounds that), and the at-most-once rules hold with it (`NoDoubleFire`, the
  other configurations' invariants, in the `refuse-*` configurations beside a retry, a crash and a
  deadline). `Bugs = {"RefuseAfterBegin"}` puts the check after `beginCall`.
- **Three kinds of call** (`Kinds`): a side effect (claimed with an attempt marker, not
  retry-safe); a retry-safe tool that changes state (Idempotent, not ReadOnly, a Compensator;
  no attempt marker, and it may fire again on every re-run); and a delegation (retry-safe, no
  effect of its own, refuses Unrecorded under the wrong authority).
- **The middleware** (`MW`, per call): call `next` and return what it returned; turn its success
  into an error; retry it; rename the call; end the call with `ErrToolNotCalled`; answer from a
  cache; return an error of its own without the sentinel; leave `next` running and give up on a
  done context; call the tool itself (`direct`).
- **The loop**: the claim, the pre-call check, the chain under the tool's timeout, the decision
  of `notCalled`, the late rule, the unknown-outcome rules, the saga failure record, the result
  write (`Journal.doFresh`), and `recordNotStarted` (a failed write is remembered, and the resume gate
  retries it: model 1's rule 4). The errgroup holds an Unrecorded refusal and a pause or halt until
  the siblings finish and joins them (`errors.Join`); every other error cancels the group.
- **The saga's rollback** (`rollbackRun`): the calls in reverse order. A failed step is skipped
  (an unknown outcome is listed); a side effect with a live marker and no result halts it; a
  result is compensated, as a memoized step whose record can fail; a retry-safe step with no
  result is re-run through its middleware chain, in a later saga drive's context, and its result
  compensated; only a re-run that reached the tool has a result. A re-run with an unknown
  outcome, or refused by the guard (the delegation's grant expired, so every later re-run would
  be refused too), is listed and the walk goes on; any other error, or a failed write, stops the
  rollback, and a later drive of the saga resumes it.
- **Faults**, each with a budget: a store write that errors (committed or not, A3), a process
  crash (every goroutine, leaked ones included, and `pendingClaims`), a run cancellation, a tool
  deadline, a guard refusal (a delegated grant expired; once it has refused it may refuse every
  later call, as an expired grant stays expired), a tool that says its outcome is unknown,
  a tool's own error, and a delegation resumed under the wrong authority, which an operator puts
  right (fair). The run is driven again until it completes, aborts a saga, or halts for ever.

Abstracted away: the model turns (one turn of one or two calls, then completion), approvals
(model 1b), the claim's own faults and other drivers (model 1), the saga's `halted` flag, pauses
inside a tool (Interrupt, Sleep), and sub-runs (a delegation has no effect of its own here).

### Model-code map

Each label is one atomic step. Function names are those of #117 as merged (`132c187`); files are
`agent/toolexec.go` (T), `agent/loop.go` (L), `agent/saga.go` (S), `agent/tool_middleware.go`
(M) and `internal/toolhook/toolhook.go` (H). A change to any function named here changes the
model in the same pull request (CONTRIBUTING, "Formal models"); every row but the no-code list
(`IEnter2`, historical; the faults but `WrongAuth`) has a `// protocol:toolcall begin ... end`
region in the Go code, which modelsync checks.

<!-- modelsync: no-code toolcall IEnter2 Crash Cancel Deadline FixAuth -->
<!-- modelsync: map toolcall -->
| Label | Go |
|---|---|
| `IEnter` | T `Agent.toolHandler`'s base handler `h`: the `origID` check (`ErrConfig`, `ErrToolNotCalled`), `ctxDone`, `toolhook.CallGuard` (H), `enterTool` (from `callOpen`, `callRefused` or `callReached`; never from a closed state); the old `ran` mark under `RanEarly` and `RanBeforeArgs` |
| `IArgs`, `IIdem` | T `journalAcceptedArgs`: the saga's accepted arguments, written always for a compensable retry-safe write (`Safety.retrySafeWrite`), so the record is also its "may have begun" mark (T3); a failure returns `argsJournalError` before the tool |
| `IRefuse` | T the enforcement points of `Agent.toolHandler`'s base handler between the saga-arguments write and `beginCall`: `enforceCaps` and `reserveCaps` (the amount caps), and the taint policy's Refuse; the refusal is a plain error from the handler with the call still reached |
| `IEnter2` | `RanEarly` only: the checks and `enterTool` after the arguments, as before round 4 |
| `IBegin` | T `countIn` (calls that are not ReadOnly, `tracked`), then `callIsClosed` (T5: no begin once the chain returned), then `beginCall` (`sealed`; `ErrToolReinvoked` for a side effect already begun); the `earlier` flag (T3) |
| `ICall` | T `t.Call` and the tool's own outcome (`toolRunning`, `toolSucceeded`, `toolFailed`, `toolUnknown` in `call.out`), through `callCounted`, whose `countOut` runs on return |
| `LStart` | L the goroutine's `gctx.Err()` check and `claimNextAttempt` (side effects only: `!retriableOnResume`) |
| `LPre` | L `Journal.doFresh`'s pre-call check (`claimed && ctxDone(sctx)`); T `Agent.toolCallFor` and the fresh `st`, `began`, `out`, `earlier` of the chain |
| `LMw`, `LWait` | M the `ToolMiddleware` chain built by `WithToolMiddleware`, as the `MW` sets allow |
| `LClose` | T `callTool` (the timeout and `late`), `closeCall`, the seal (`began` CAS to `beganSealed`), `running` (`tracked` and `countRunning`, whatever the chain's state, T6) and the unknown-outcome rules after `h` returns, with `Agent.unprovenFailure`; L `notCalled`, the `late` rule, `argsJournalError`, `sagaStepMayHaveBegun`, `StepSagaFail` with `OutcomeUnknown`; in a rollback re-run (`rbm`), S the `state != callReached` check |
| `LRec`, `LNS` | L `Journal.doFresh`'s insert (S `a.store.do` of `ToolResultStep` in a re-run), `recordNotStarted` |
| `LRet` | L the goroutine's deferred classification (held or cancelling the errgroup) |
| `DOpen`, `DGate`, `DWait` | L `Agent.runLoop`'s `Load` (its `values`), the resume gate (`liveAttempts`, `toolHalt`), the errgroup's `Wait`, `errors.Join` and the drive's return |
| `DRollback`, `DRbStep` | S `Agent.rollback` and `Agent.rollbackRun`'s reverse walk: `failed` and `failedUnknown`, the `sagaArgsStep` listing of a failed retry-safe write (T3), the `started` halt (`toolHalt`), `!safety.RetrySafe()` skip |
| `DRbWait` | S the re-run of a retry-safe step with a compensator through `toolH` and `callTool`; `ErrToolOutcomeUnknown` lists it in `unknown` and the walk goes on, any other error stops it |
| `DRbComp`, `DRbNext` | S the memoized `sagaCompensateStep` (`Compensator.Compensate`, then its record) |
| `Crash`, `Cancel`, `Deadline`, `WrongAuth`, `FixAuth` | the faults; `WrongAuth` is H `Unrecorded` from a delegation under the wrong authority |

Not modelled: approvals (model 1b), sub-agent rollback recursion (`asSubAgent`, `bindRollback`),
the walk of a call's programmatic sub-runs (`walkSubRuns`, `rollbackSubRun`, `subRunLinks`),
pauses inside a tool, and an unregistered tool in the rollback (`tool == nil`).

### Properties

| Property | Kind | Statement |
|---|---|---|
| `RefusedNeverBegan` | invariant | an invocation the handler refused before `beginCall` never began the tool (per invocation: a later invocation of the same call may legitimately begin it) |
| `NoDoubleFire` | invariant | a side effect fires at most once per call across drives; a call recorded as a known failure (or a saga failure) never fired, nor did an attempt recorded as not started; no call's effect (a retry-safe one included) fires after the rollback recorded its compensation |
| `TruthfulRecord` | invariant | a not-started record, or a failure recorded because the call was not called, means the tool never began; a failure whose text says the tool already ran means it began |
| `NoLostSibling` | invariant | a drive that returns only an Unrecorded refusal has recorded every side effect whose tool began |
| `SagaAccounted` | invariant | after a rollback, every effect still in place (a side effect's, or a retry-safe step's that changes state) is listed as an unknown outcome, or the rollback halted at or before it; the compensated ones are undone |
| `ArgsAfterReach` | invariant | the saga's accepted arguments are journaled only for a call that was reached |
| `BoundNotHit` | invariant | no claim is blocked by the attempt bound |
| `NeverBegunProgress` | liveness | a side effect whose live attempt never began does not halt for ever, unless a crash erased the process's record of the attempt |
| `UnrecordedContinues` | liveness | a run whose only issue is an Unrecorded refusal completes once driven under the right authority |
| `RollbackEnds` | liveness | a failed saga's rollback reaches its end (`SagaAborted`, or a halt for a human) |

Liveness assumes a middleware within the ToolMiddleware contract: one that leaves `next` running,
or ends a call without it and without `ErrToolNotCalled`, is answered with a halt by design.

### Configurations

Times are TLC's own on the development machine (Apple M1 Pro); each passing config is also run
for vacuity. The whole `toolcall/` pull-request set (ci, regress, finding and
limit configs) is about 2 minutes of TLC time on the CI runner, shared with the
other models' configurations four at a time. The model states #117's rules after its fifth review and the fixes of model 9's own
findings (below).

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `refuse-one`, `refuse-saga` | ci | `contract-one` (and the same in a saga) with a refusal before `beginCall`: a recorded known failure, never begun, at-most-once intact (vacuity `RefusedNotReachable`) | 53,237 / 60,707 | 4 s |
| `refuse-reach` | ci | reachability: the handler refuses a call (`RefusedNotReachable` violated) | 666 | 2 s |
| `contract-one` | ci | one side effect, middleware within the contract (a result check included), every fault | 34,618 | <1 s |
| `adv-one` | nightly | one side effect, any middleware but a direct call (retries, `next` left running, errors without the sentinel), every fault | 1,004,140 | 5 s |
| `saga-adv` | nightly | a saga Compensator with rewritten arguments (the accepted-arguments write), any middleware but a direct call, four attempts | 1,305,093 | 10 s |
| `hedge-one` | ci | a hedging wrapper: `next` left running, given up on a done context | 8,533 | <1 s |
| `direct-one` | ci | a middleware that calls the tool itself | 1,411 | <1 s |
| `siblings` | nightly | a side effect and a delegation that refuses Unrecorded; a cancellation, an error reply | 191,877 | 2 s |
| `live-contract` | nightly | `NeverBegunProgress`, contract middleware and retries without a cache answer, every fault | 88,448 | 3 s |
| `live-saga-args` | ci | `NeverBegunProgress` with the accepted-arguments write | 83,483 | 3 s |
| `live-unrec` | ci | `UnrecordedContinues`, a side effect and a delegation | 1,136 | 1 s |
| `saga-idem` | nightly | a retry-safe saga step that changes state, contract middleware, every fault (T3's shape) | 532,471 | 3 s |
| `rollback-rerun` | nightly | the rollback re-runs a retry-safe step cut off by a sibling's saga failure: `next` left running, a cache answer, a cancellation (T4, T5) | 245,482 | 3 s |
| `live-rollback` | ci | `RollbackEnds`: a result check that rejects every success of the re-run step | 900 | 1 s |
| `rollback-guard` | ci | the rollback's re-run refused by `toolhook.CallGuard` (an expired delegation grant, which may refuse every later re-run too): listed as an unknown outcome, and the rollback ends (model 11's D2) | 26,049 | 3 s |
| `deep-adv-a2` | nightly | one side effect, any middleware, two extra invocations and two error replies, four attempts | 54,569,064 | 8 min* |
| `deep-adv-two` | nightly | two side effects, any middleware but a direct call, a cancellation and an error reply | 103,675,470 | 16 min* |
| `deep-two-side` | nightly | two side effects, contract middleware, every fault | 5,913,713 | 38 s* |
| `deep-siblings` | nightly | a side effect and a delegation, contract middleware on both, every fault | 65,561,449 | 24 min* |
| `deep-live-siblings` | nightly | `NeverBegunProgress` over the siblings with faults, without a cache answer | 3,338,804 | 4 min* |
| `deep-saga-idem-adv` | nightly | a retry-safe saga step that changes state, any middleware but a direct call, every fault | 6,651,541 | 48 s* |
| `deep-rollback-rerun` | nightly | the rollback's re-run with an error reply and a deadline beside the cancellation, four attempts | 29,286,833 | 5 min* |

\* The nightly times are TLC's own on the development machine while it ran other jobs (a load
average of about 30 on 10 cores), so they are upper bounds; on an idle machine `deep-siblings`
took about 5 minutes and `deep-adv-a2` about 3.

Regressions (each must fail with its property, and passes with its `Bugs` flag removed):

| Config | The historical rule | Expected | Trace |
|---|---|---|---|
| `regress/refuse-after-begin` | the refusal check sits after `beginCall` (a cap reserved once the tool was begun): the call is refused and recorded as a known failure for a tool that may have run (`RefuseAfterBegin`) | `RefusedNeverBegan` | 1,490 states |
| `regress/abandoned-next` | R117-6 (round 1): "not called" was the flag the base handler sets before `t.Call`; a middleware left `next` running and returned first (`FlagRule`) | `NoDoubleFire` | 22 states |
| `regress/direct-call` | round 2, item 2: under the flag rule, a middleware calling the tool itself left the flag unset (`FlagRule`) | `NoDoubleFire` | 11 states |
| `regress/refused-leak` | round 4, finding 1: `refused` was not terminal, so a leaked `next` moved it to `reached` after the call was recorded (`RefusedNotTerminal`; with T5's rule, no begin after the chain returned, as `NoClosedBegin`, it is stopped there too) | `NoDoubleFire` | 26 states |
| `regress/ran-early` | round 4 (c): the `ran` mark came before the refusal checks, so a retry of a refused call was recorded as "already ran" (`RanEarly`) | `TruthfulRecord` | 26 states |
| `regress/sealed-args` | round 5, F4: no began word, so a saga call whose accepted-arguments write a cancellation cut off was "called" and halted for ever (`NoBeganWord`) | `NeverBegunProgress` | 19 states |
| `regress/sibling-cutoff` | round 5, F1: an Unrecorded refusal cancelled the errgroup and cut off a sibling side effect in flight (`UnrecCancels`) | `NoLostSibling` | 62 states |
| `regress/sibling-cutoff-live` | the same, as liveness: the cut-off sibling halts the re-drive the refusal asked for | `UnrecordedContinues` | 41 states |
| `regress/t1-maperr` | model 9, T1: a middleware turned the tool's success into an error, recorded as a known failure (`NoToolOutcome`) | `NoDoubleFire` | 17 states |
| `regress/t1-saga-maperr` | T1 in a saga: a saga failure the rollback skipped and listed nowhere (`NoToolOutcome`) | `SagaAccounted` | 23 states |
| `regress/t1-retry` | T1: a retry refused after the tool fired, recorded as the call's known failure (`NoToolOutcome`) | `NoDoubleFire` | 25 states |
| `regress/t1-leak` | T1: `next` left running; the middleware's own error recorded while the tool fires (`NoToolOutcome`) | `NoDoubleFire` | 20 states |
| `regress/idem-saga-skip` | the P12 final review, bug 2: a retry-safe saga step that changes state, whose success a middleware turned into an error, was a known saga failure the rollback skipped (`IdemSagaSkip`, with `NoIdemBegan` as the code then was; fixed in #117 `be367d7`) | `SagaAccounted` | 23 states |
| `regress/t3-idem-earlier-attempt` | model 9, T3: a retry-safe saga step that changes state fired, was cut off with nothing recorded, and its re-run failed: the rollback skipped it (`NoIdemBegan`) | `SagaAccounted` | 29 states |
| `regress/t4-cache-while-running` | model 9, T4: a cache answer while `next`, left running, was in the tool; recorded and compensated before the effect landed (`NoRunningCheck`) | `NoDoubleFire` | 42 states |
| `regress/t5-begin-after-return` | model 9, T5: a `next` left running began a retry-safe tool after its chain returned and its compensation was recorded (`NoClosedBegin`) | `NoDoubleFire` | 67 states |
| `regress/t6-cache-while-earlier-runs` | model 9, T6: a re-drive's cache answer while an earlier drive's invocation was in the tool; recorded and compensated before it landed (`RunningReachedOnly`) | `NoDoubleFire` | 55 states |
| `regress/rollback-no-end` | model 9: the rollback's re-run stopped on any error, so a result check rejecting every success left it with no end (`NoRbUnknown`) | `RollbackEnds` | 71 states |
| `regress/rollback-guard-stops` | model 11's D2, fixed in #133: the rollback's re-run that the guard refused stopped the rollback, and an expired grant refuses every later re-run too, so it had no end (`RbGuardStops`) | `RollbackEnds` | 26,556 states |
| `regress/t2-ran-before-args` | model 9, T2: the `ran` mark preceded the accepted-arguments write, so a retry after a failed write recorded "already ran" (`RanBeforeArgs`) | `TruthfulRecord` | 41 states |

Accepted limits:

- `limits/direct-then-next`: a middleware that calls the tool itself and also gets a refusal
  from `next` ends `refusedClosed`, indistinguishable from a call that never ran
  (`NoDoubleFire`). Calling the tool itself is outside the contract; alone it is answered with a
  halt (`direct-one`).
- `limits/cache-write-fails`: a middleware answers without `next` (a cache) and the result write
  fails. A closed call counts as possibly called (it could have called the tool itself), so the
  re-drive halts on a tool that never began (`NeverBegunProgress`).

### Findings

Found by this model in #117 at `0e0efc3`, each with a failing Go test, and fixed in #117 as the
model checked them (`a976104`); their counterexamples are the `t1-*` and `t2-*` regressions.

- **T1: a known failure was recorded for a side effect whose tool began and did not itself
  fail.** The loop decided "known failure" from the chain's error alone. The tool may have
  succeeded and a middleware turned that into an error (a result check, which the contract
  allows), or the chain returned a later invocation's refusal (a retry answered
  `ErrToolReinvoked`, or refused by the guard), or the middleware returned while `next` still ran
  the tool. The journal then said the call failed though its effect fired; in a saga the step was
  a `StepSagaFail` without `OutcomeUnknown`, which the rollback skips as "made no change" and
  `SagaAborted` listed nowhere. The fix: the base handler records the tool's own outcome
  (running, succeeded, failed, unknown); when the chain returns an error for a side effect whose
  tool began and did not itself fail, while its context is not done, the error is an unknown
  outcome: nothing is recorded and the run halts.
- **T2: "already ran" was recorded for a tool that never began.** Round 4's fix (c) moved the
  `ran` mark after `enterTool`, but it still preceded the accepted-arguments write. When that
  write failed, the tool never began (the seal made the call not called, rightly), yet a retry of
  `next` was answered "already ran and is not retry-safe", and that text was journaled. The fix:
  no `ran` map; an invocation that finds the began word `yes` is the reinvocation.

Found by the model's extension to retry-safe steps and the rollback's re-run, in #117 at
`10e889b`, each with a failing Go test, and fixed in #117 as the model checks them (`be4241f`,
`257596f`, `bb3dd20`); their counterexamples are regressions:

- **T3: an earlier attempt of a retry-safe saga step was listed nowhere**
  (`regress/t3-idem-earlier-attempt`, `NoIdemBegan`, `SagaAccounted`). A retry-safe call has no
  attempt marker. A step that changes state fired, the run was cut off (a cancellation, a crash)
  with nothing recorded, and the re-run failed with a known failure (its own error, a denial):
  the rollback skipped it as one that made no change, and the first attempt's effect stayed. The
  fix: the saga-args record, written before the call, is the "may have begun" mark of such a
  step, and a later known failure of it is an unknown outcome, listed.
- **T4: a success recorded while the tool still ran** (`regress/t4-cache-while-running`,
  `NoRunningCheck`, `NoDoubleFire`). A middleware left `next` running and answered from a cache;
  the call was recorded, and in a saga compensated before the tool's effect landed. The fix: a
  nil chain return while any invocation of the call is in the tool (of this chain, or one left
  running past an earlier drive) is an unknown outcome. One outcome word per chain is not enough:
  a sibling invocation overwrites it, and it does not see an earlier chain's.
- **T5: a retry-safe tool began after its chain returned** (`regress/t5-begin-after-return`,
  `NoClosedBegin`, `NoDoubleFire`). `closeCall` leaves a reached call `reached`, so a `next` left
  running entered the tool again after the result, and the compensation, were recorded. The fix:
  no invocation begins the tool once its chain has returned.
- **The rollback's re-run had no end** (`regress/rollback-no-end`, `NoRbUnknown`,
  `RollbackEnds`). `rollbackRun` stopped on any error of the re-run, so a result check that
  rejects every success left the rollback returning an error on every drive of the saga, with no
  `SagaAborted` and no halt to resolve. The fix: a re-run whose outcome is unknown is listed, and
  the rollback goes on; a re-run answered without reaching the tool (a cache) is such an outcome.

Found after T4's fix, at `7c0ffd9`, with a failing Go test, and fixed in #117 (`38c1e69`):

- **T6: a cache answer while an earlier drive's invocation is in the tool**
  (`regress/t6-cache-while-earlier-runs`, `RunningReachedOnly`, `NoDoubleFire`). T4's fix reads
  the in-flight count only for a chain that reached the tool. A drive was cancelled while a
  `next` left running was in a retry-safe tool (nothing recorded); the re-drive's middleware
  answered from a cache without reaching the tool; the answer was recorded and, when a later
  step failed the saga, compensated, and the first invocation's effect landed after. The fix: a
  result while the count (of calls that are not ReadOnly, keyed by store, run and call) is above
  zero is an unknown outcome, whatever the chain's state.

## Model 10: the run lifecycle and recovery

`lifecycle/Lifecycle.tla` checks how a run reaches its end and how recovery finds the runs that
have not: the end markers, the drives that write them, the recovery passes that re-drive what is
left, and how long a dead holder's run waits. It is a model of its own; the claim protocol under
the calls is model 1's, reduced here to one marker per call (first writer wins), with a lost or
errored claim leaving the run halted.

### What is modelled

- **End markers.** `run:complete` (the loop's terminal turn, `Journal.put`), `run:aborted` (a saga
  whose rollback finished, `Agent.rollback`) and `run:cancelled` (reserved; written by P14's
  `Cancel`, D1 in `docs/design/api-v1.md`). Each is its own key, first writer wins, and the model
  keeps them in journal order (A2).
- **Drives.** A leased `Run` (`Lease` around `Agent.Run`, the primary), a plain `Run` (no lease),
  and the `resume` a recovery pass calls (the model's resume is `Run`, as a saga or not). A drive loads
  the run, returns a finished run's end, halts on a live attempt with no result (the resume gate),
  pauses on a pending approval, claims and calls up to two side effects, records each result, and
  writes `run:complete`, or, for a saga whose call failed, rolls back and writes `run:aborted`.
- **Recovery.** `Recover` (one pass) and `RecoverLoop` (a pass every interval) per worker: the
  `Lister` filter (no end marker), the in-flight set, a slot that waits for a free slot (the
  model's concurrency is 1), and `recoverRun`: `AcquireLease`, `runEnded` under the lease (#114),
  `resume`, the deferred `ReleaseLease`. Runs are listed in id order, as the SQL stores list them.
- **Leases.** Owner and time left. A holder's renewer keeps its lease live; a stalled or dead
  holder's lapses after `TTL` ticks, and any holder may then take it. A holder that wakes from a
  stall keeps driving until its renewer notices the loss and cancels its context (`ErrLeaseLost`):
  a claim and a not-yet-called effect stop there, a result is still recorded
  (`context.WithoutCancel`).
- **The operator.** `ResolveHalt` (`checkNoLiveDriver` takes the run's lease, then the result is
  written, first writer wins) and `Approve`. Never assumed to act. The run whose lease the check
  takes is the one the halted call's drivers lease (`treeRootID`): the root run for a sub-agent's
  run, and a session turn's run for the turn and every sub-run inside it (#137, R137-1; the check
  leased everything before the first `>` before, which missed a live turn's driver and took a
  root run named like the session for one).
- **Cancel (P14, D1).** `Cancel` of a run that is not over writes `run:cancelled`. The drive's
  checks follow `CancelRule`: `"turn"` is D1's original text (a `Get` when a drive starts and at
  every turn boundary); `"claim"` is the adopted L2 rule, a check after the claim is won and
  before the call that records the attempt as not started. `VerdictRule = "first"` is the adopted
  L3 rule: the first end marker in journal order is the run's end, and a drive or `Cancel` that
  wrote a marker reads the markers again before it reports. On a saga (`Api.sagaCancel`):
  `"marker"` is D1 as first written (`run:cancelled`, and the drive that sees it rolls back and
  writes `run:aborted`); `"request"` is the adopted L4 rule: `Cancel` reads `run:start`, refuses a
  run with none (`ErrNotStarted`), and on a saga writes a rollback request
  (`run:cancel-requested`), which is not an end marker; the drive that sees it rolls the run back
  and writes `run:cancelled`, the saga's final marker.
- **The run header and per-run options (P14, B1, D3).** The primary's first drive writes
  `run:start` with its caller's options (first writer wins); every later drive (a `Resume`, a
  recovery drive) loads them. An option set is a tool filter (the calls whose tools the run may
  use), a turn limit (the calls the whole run may make), and one value standing for every other
  journaled setting (system prompt, sampling, tool choice, output mode, typed schema,
  principal). A later caller (`Res`, a `Resume` of the primary's run) passes options of its own:
  a different limit is journaled as an amendment `run:limits:<n>` and takes effect, any other
  difference is `ErrConfig`. `Api.opt = "caller"` is the code before P14 (each drive runs its own
  caller's options, or the agent's defaults). A call outside the journaled filter is refused at
  dispatch, its error result recorded (`Api.filter = "dispatch"`); `"request"` only narrows the
  tools the model is offered. The model's calls are fixed, so a call to a filtered-out tool stands
  for a model that names a tool it was not offered, or a turn replayed from the journal.
- **Status (P14, D8).** Reads one run at any time: `run:start`, then the end markers, by one
  `Load` (`"load"`), by one `Get` per marker (`"gets"`), or by the `Get`s and, once any marker
  was found, the `Get`s again (`"regets"`). A paused, halted, running or limit-stopped run has no
  end marker and reports `Started` (D8: pauses are not journaled).
- **Not-started runs (P14's dispatch).** Recovery reads `run:start` under the lease; a run with
  none is skipped and reported (`ErrNotStarted`) once per worker process (`"report"`); the
  variants report it every pass (`"every"`) or skip it for good once reported (`"remember"`).
- **Faults.** Error replies on every write (A3: committed or not), crashes (a worker restarts with
  new lease tokens and an empty in-flight set; the primary does not restart), and a lease holder
  that stalls past its TTL.
- **Time.** A discrete clock (`Tick`) runs the leases and each loop's ticker (a buffered tick, as
  `time.Ticker`). Under `Timed`, every process takes at most one step per tick and none lets a
  tick pass while it can step (`Settled`), so a step is one store round trip and a pass's length
  is visible. Without `Timed` (the safety configurations) time and processes interleave freely,
  which covers every relative speed.

Abstracted away: the model's conversation (the calls of a run are fixed), the claim protocol's
numbered attempts and remembered claims (model 1), compensation (models 5 and 9), sub-runs and
sessions (`recoverable`; a halt in either is resolved under the lease of its tree root,
`treeRootID`, which is the run modelled here), renewal errors short of a lapse, `Recover` without a `Leaser`, a pass's
concurrency above 1 (a pass with C slots walks C halted runs at a time; the pickup delay scales
with the halted runs divided by C), the compensations of a rollback (one step here; models 5
and 9), token budgets as distinct from turn limits (both are limits under rule 2), typed runs
and their resumers (`ResumeTyped`), and image input.

### Model-code map

<!-- modelsync: no-code lifecycle Stall Wake Crash RedEnd -->
<!-- modelsync: map lifecycle -->
| Label | Go |
|---|---|
| `DIdle` | `Lease` (`AcquireLease` under `<holder>#<token>`, `leaseToken`); for the primary, the caller's `Lease` around `Agent.Run`, or a plain `Agent.Run` |
| `DCheck` | `recoverRun`'s `runEnded` under the lease: `Store.Get` of each name in `endOfRunMarkers`; P14's dispatch: `startUnderLease` (one `Get` of `run:start`, decoded in one pass, `decodeStartEntry`), a run with none skipped and reported once per process (`ErrNotStarted` through `WithRecoverErrors`; the process remembers its 65,536 most recent reports, an LRU the model does not bound); a run holding a redacted record is refused, whatever it holds: `Journal.open`'s refusal, which `Recover` reports as the run's error) |
| `DResume` | `recoverRun` calling `resume(ctx, runID)` |
| `DOpen` | `Agent.runLoop`: `Journal.open`, `firstEnd` (the first end marker in the `Load` is the run's end: `completedAnswer` for a completed run, to a drive with the input it answered (`checkFinishedStart`, #137), `endedErr` for a cancelled one), `openPlan` (`run:start`'s options and the limit amendments from the same `Load`, `holdDrive`'s `ErrConfig` comparison), the resume gate (`toolHalt`, `HaltCrashed`), a saga's rollback request in the `Load` (`cancelTrip`), the approval pre-pass (`ApprovalPending`) |
| `DStart` | `openPlan`: the first drive's `run:start` insert (`newStart`, the caller's options; `Journal.put`, first writer wins); `openPlan` reports the write and `Agent.runLoop`'s open loads the run again (`goto DOpen`, #138 review) |
| `DAmend` | `openPlan`: the `run:limits:<n>` insert of a later drive's different limit (`journaledLimits`, `applyAmendment`); then, as for `DStart`, the open loads the run again |
| `DTurn` | `Agent.runLoop`'s turn boundary: `cancelSeen` (one `Get` of `run:cancelled`, or of `run:cancel-requested` on a saga) once a turn's calls have run since the `Load` (`runPlan.checkTurn`), `leaveCancelled`, and the turn limit (`runPlan.maxTurns`) |
| `DClaim` | `claimNextAttempt` / `Journal.claim` (model 1), under the drive's context; the journaled tool filter at dispatch (`runPlan.allows`, `refuseFiltered`: the call's error result recorded) |
| `DPost` | `postClaim`: `cancelSeen` once the claim is won, before the call, and `recordNotStarted`; the turn's calls not yet claimed do not start (`cancelled`) |
| `DCall` | `Journal.doFresh` (the tool call's result step): the `sctx.Err()` check, `t.Call` |
| `DRecord` | `Journal.doFresh`'s insert of the result (under `context.WithoutCancel`) |
| `DRollback`, `DAbort` | `Agent.rollback`: `rollbackRun`, then `writeEnd` of `run:aborted`, or of `run:cancelled` after a rollback a cancellation asked for (`cancelTrip`, L4) or a failure's rollback of a saga whose rollback request exists (one `Get` of `run:cancel-requested`: `AbortKind`, #138 review), or, for a saga sub-run, whose tree root was cancelled (`rootCancelRecord`, from the root's store; this model has one run, and model 11 does not tell the end markers apart, so Go tests cover it); `runSagaWithTelemetry` reads the request before a recorded failure (`DOpen`'s order) |
| `DComplete` | the loop's terminal: `Journal.put` of `run:complete` |
| `DVerdict` | `writeEnd`'s read-back after `run:complete` (and after `Agent.rollback`'s marker): one `Get` per end marker the run can hold beside it (`endOthers`), the lowest `Seq` first; `endedErr`, `endVerdict` |
| `DRel` | `Lease`'s deferred `ReleaseLease` |
| `PList`, `PNext`, `PSlot`, `PWait` | `RecoverLoop`'s `pass` and `every`: `lister.Runs(ctx, recoverFilter)` in the full pass (process `"pass"`), `lister.Runs(ctx, lapsedFilter)` in the lapsed loop (process `"tkp"`, `PassRule = "split"`; its slots are `WithRecoverLapsedConcurrency`'s, the `"tko"` driver); `recoverable`; `PNext`'s `InFlight` is the `inFlight` check before the slot wait; `PSlot` is the slot wait, then the in-flight re-check and mark under the lock (the model does not re-check: a run the other loop took meanwhile reaches `DIdle` and is refused by the lease, where the code skips it before acquiring); the ticker (`Recover`: one pass) |
| `OPick`, `OLease`, `OWrite`, `ORel` | `ResolveHalt` / `resolveHalt` with `checkNoLiveDriver`'s lease of the halted run's tree root (`treeRootID`); `Approve` |
| `CGet`, `CIns`, `CRead`, `CReq` | `Cancel` (D1): the end-marker `Get`s (a run already cancelled is `nil`, a run otherwise over `ErrRunEnded`: `cancelVerdict`, a maintainer decision) and `RecordedStart` (L4: none is `ErrNotStarted`), `writeEnd` of `run:cancelled` and its read-back (L3), and a saga's rollback request `run:cancel-requested` (L4). `Cancel`'s reads are not one atomic step (a drive can write `run:complete` between them): the model's `CGet` is one step, and the read-back after the write is what settles the run's end, which `VerdictAgreement` checks |
| `SPick`, `SStart`, `SGet` | `Status` (D8): one `Load` (`Journal.Records`), `run:start`, then the first end marker in it (`firstEnd`) |
| `Tick` | wall-clock time: `driveWithRenew`'s renewal, lease expiry, `RecoverLoop`'s `time.Ticker` |
| `Stall`, `Wake`, `LeaseNotice` | a process pause; `renewLoop` returning `ErrLeaseLost` and cancelling the drive |
| `Crash` | a process dies (a worker restarts) |
| `RedEnd` | an operator erases a finished run's end marker (`bide journal redact`, `agent.Redact`; no code in the run's own path): the row keeps its name and place, and the readers of an end marker read it by name (`firstEnd`) |

`Leaser.ReapLeases`, which each lapsed pass of `RecoverLoop` calls first, is not modeled: it deletes the
lapsed leases of ended runs, of runs with no entry and of session and sub-agent runs (an ID with a
`>`, which no pass takes over), checking the expiry in the same statement,
and deleting a lapsed lease changes nothing a holder can observe, since any holder may take it.

### Properties

| Property | Kind | Statement |
|---|---|---|
| `NoResumeOfFinished` | invariant | a recovery pass never calls `resume` for a run holding an end marker |
| `OneDriverPerEpoch` | invariant | no two drives hold a live lease on one run at once (each acquisition of a free or lapsed lease is an epoch, owned by one drive's token) |
| `OneLiveDriver` | invariant | no two drives of one run run at once with live contexts |
| `NoDoubleCompletion` | invariant | a run is never both completed and aborted, and each end marker is written once |
| `OneEnd` | invariant | a run holds at most one end marker |
| `VerdictAgreement` | invariant | a drive or `Cancel` that reports how a run ended agrees with the run's first end marker |
| `FinishedFinal` | invariant | no effect fires under a claim won after `run:complete` or `run:aborted` |
| `CancelFinal` | invariant | no effect fires under a claim won after `run:cancelled` (or a saga's rollback request) is in the journal, and a drive that read it claims nothing (P14, under every rule below) |
| `NoFireAfterCancel` | invariant | no effect is called once `run:cancelled` is in the journal (the literal form; not achievable, see the limits) |
| `AtMostOnce` | invariant | each call fires at most once |
| `EndMarked` | invariant | a drive that reports a run complete or aborted leaves the marker |
| `OutcomeRecorded` | invariant | an effect whose driver returned, did not crash and got no error on its record write is recorded |
| `BoundedPickup` | invariant (Timed) | a run whose lease holder died is taken over within `Bound` ticks of its lease lapsing |
| `PickedUp` | liveness | a run whose lease holder died is eventually taken over, or ends |
| `StatusTruthful` | invariant | `Status` reports a run completed, aborted or cancelled only if that is its first end marker in journal order, and started only if, at an instant during the call, it held `run:start` and no end marker (P14, D8) |
| `FilterHonoured` | invariant | no effect fires for a call whose tool is outside the run's journaled filter, whichever drive runs it (P14, D3) |
| `RunOptionsDurable` | invariant | every drive, a `Resume` and a recovery drive included, runs under the options journaled when it loaded the run (`run:start`'s filter and settings, its limit or the last amendment's), and fires no effect past that limit (P14, B1) |
| `NoFireOverLimit` | invariant | no effect fires past the limit journaled at that moment (the literal form; see the limits) |
| `CancelRollsBack` | invariant | a cancelled saga with an effect in place, no finished rollback, and no `run:complete` first, is still listed by recovery (no end marker) or being driven (P14, D1 on a saga) |
| `NotStartedOnce` | invariant | recovery reports a run with no `run:start` at most once per worker process (P14's dispatch) |
| `StartedRunSettles` | liveness | a started run ends, or halts for an operator (configurations with no pauses or limits): recovery never skips a run for good because it once had no `run:start` |
| `EffectNotReachable`, `PickupNotReachable` | vacuity | must be violated |

`BoundedPickup` is a bounded-response property: under `Timed`, time cannot pass while a process
can step, so a tick is an upper bound on a round trip, and a takeover within `Bound` ticks is a
safety property over the ghost clock `age`. `PickedUp` is its unbounded form, which holds under
both rules; only the bound shows the cost of a pass.

### Recovery cost: the pickup bound (L1, fixed by #126)

`RecoverLoop`'s godoc, since v0.9.0, says a dead holder's run is picked up within about one
interval of its lease expiring only while a pass is short: a pass visits every unfinished run it
lists, halted ones included, at about five store round trips each, and the next pass starts only
once this one has handed out every run. The model makes that cost visible. Under `Timed`, a
halted run's visit is five steps of the worker's slot (`DIdle` with the lease, `DCheck`,
`DResume`, `DOpen`'s halt, `DRel`), and the pass hands one run to the slot at a time, so a pass
over H halted runs takes about 5H ticks.

**L1 (`regress/pickup-halted-pile`, `BoundedPickup`).** Runs are listed in id order, so older
halted runs come first. A leased primary's run is listed last and the primary dies. In the
shortest counterexample (two halted runs) the pass listed all three runs, its slot is visiting
halted run 1 when run 3's lease lapses, and run 3 waits for the visits to runs 1 and 2, past a
bound of 4 (where the trace stops). When the lapse comes just after the pass tried run 3 (its
lease still live), the wait is the whole next pass: 10 ticks with two halted runs. The smallest bound that holds grows with the
halted runs (TTL 2, interval 2, one worker, concurrency 1; the smallest `Bound` at which
`BoundedPickup` holds, found by checking each bound in turn):

| Rule | 0 halted runs | 1 | 2 | 3 |
|---|---|---|---|---|
| v0.9.0 (`all`) | 4 | 5 | 10 | 15 |
| lapsed runs first (`lapsedFirst`) | 4 | 5 | 10 | 15 |
| `split` (since #126) | 3 | 3 | 4 | 4 |

**The rule (`PassRule = "split"`, `pickup-split`), `RecoverLoop` since #126.** L1 is now a regression. Each worker runs a second loop,
on the same interval, that lists only the unfinished runs whose lease row has lapsed (the stores
delete a row on release, so a lapsed row means its holder died or stalled) and drives them with a
slot of its own. The full pass is unchanged and still re-drives the halted and never-leased runs.
A dead holder's run is then taken over within 3 or 4 ticks of the lapse with 0 to 3 halted runs
(the interval is 2), against 4, 5, 10 and 15 under v0.9.0's rule: about one halted run's visit
per halted run listed before it. Ordering each pass's list with the lapsed runs first is not enough
(`PassRule = "lapsedFirst"`, `findings/pickup-lapsed-first`): a lease that lapses while a pass
walks the halted runs still waits for the next pass. The rule needs a store query for runs with
a lapsed lease (`RunFilter.LeaseLapsed`) and its own concurrency (`WithRecoverLapsedConcurrency`).

`PickedUp` holds under every rule but the historical one (`regress/skip-when-busy`): without a
bound, a slow pass is not a liveness failure, which is why the docs could only be narrowed and the
bound needs the clock.

### P14: the rules the Run API must implement

The model states P14's rules (`docs/design/api-v1.md`, item 1: D1 `Cancel`, D3 the per-run tool
filter, D8 `Status`, the journaling rule, recovery dispatch) as the drive, `Cancel`, `Status` and
recovery steps above, under `Api = ApiP14` (`LifecycleMC.tla`). The passing configurations
(`life-cancel`, `life-cancel-plain`, `life-cancel-saga`, `life-status`, `life-status-load`,
`life-filter`, `life-limits`, `life-not-started`, `life-redact`, and the nightly `deep-cancel-plain`,
`deep-cancel-saga`, `deep-options`, `deep-filter`) check every property under them; each rule
has a regression or finding that fails without it. P14 implements these rules; a change to one
changes the model first.

`Cancel` (D1):

1. `Cancel` reads the end markers and refuses a run that is over.
2. A drive checks for `run:cancelled` when it starts (its `Load`) and at every turn boundary (one
   `Get`), and starts no claim after seeing it. Calls already in flight finish and record their
   results.
3. **L2 (adopted).** Once a claim is won and before the call, the drive reads `run:cancelled`
   again (one `Get` per side-effect call); if it is there, it records the attempt as not started
   and stops (`regress/cancel-turn-check`).
4. **L3 (adopted).** The first end marker in journal order is the run's end for every reader.
   Every writer of an end marker (`Cancel`, the terminal turn, the rollback) reads the end
   markers back and reports the first (`regress/cancel-verdict`). A writer may read back with one
   `Get` per marker: its own marker is visible, so by A2 every marker before it is too, and the
   lowest `Seq` is the first (argued, not checked: the model's read-back is one step).
5. **L4 (adopted).** `Cancel` reads `run:start`: a run with none is `ErrNotStarted`, and nothing
   is written. On a saga, `Cancel` writes a rollback request (`run:cancel-requested`), which is
   not an end marker, so the
   `Lister` filter still returns the run; the drive that sees the request (at its start, at a turn
   boundary, or after a won claim, the checks of rules 2 and 3) rolls the run back and writes
   `run:cancelled`. A saga whose `run:complete` lands first is complete. `Cancel` on a saga
   returns once the request is durable; `Status` reports `Started` until the rollback's
   `run:cancelled` (`regress/cancel-saga-marker`).
6. `Recover` and `RecoverLoop` exclude `run:complete`, `run:aborted` and `run:cancelled` through
   the `Lister` filter, and not the rollback request.

`Status` (D8):

7. **L6 (adopted).** `Status` takes the state from one `Load` (a prefix of the journal, A2), or
   from one `Get` per end marker followed, when any marker was found, by the `Get`s again; the
   marker with the lowest `Seq` is the state. One round of `Get`s is not enough
   (`regress/status-gets`). No end marker is `Started` (running, paused, halted, stopped at its
   limit); no `run:start` is `NotStarted`.

Per-run options (the journaling rule, B1):

8. The first drive inserts `run:start` with its caller's options and runs under the stored entry
   the insert returns (first writer wins), not its own values.
9. Every later drive (`Resume`, `Run` of an existing run, a recovery drive) runs under
   `run:start`'s options and the last limit amendment, loaded with the run; a recovery resumer
   passes no per-run option (`regress/options-from-caller`, `regress/limits-from-caller`).
10. A later drive whose limit differs writes `run:limits:<n>` before it drives and runs under
    it. An amendment binds the drives that load the run after it; a drive already running keeps
    the limit it loaded (`limits/limit-lowered-in-flight`).
11. A later drive whose filter or other setting differs (system prompt, sampling, tool choice,
    output mode, typed schema, principal) is `ErrConfig`, before any model call.
12. The turn limit is checked against the drive's journaled limit when it starts and at every
    turn boundary.

The tool filter (D3):

13. **L5 (adopted).** The filter is enforced at dispatch, against the journaled filter: a call
    naming a tool outside it (a model naming a tool it was not offered, a turn replayed from the
    journal) is refused with an error result recorded, and its effect never fires. Narrowing
    `Request.Tools` alone is not enough (`regress/filter-request-only`).

Recovery dispatch:

14. Recovery reads `run:start` under the lease for every run it visits; a run with none is
    skipped and reported (`ErrNotStarted`) once per process (`regress/not-started-every-pass`).
15. **L7 (adopted).** What the process remembers is the report, not the skip: `run:start` is read
    again on every pass, so a run that starts after a pass found it unstarted is recovered
    (`regress/not-started-remembered`).

What no rule gives, stated as limits: an effect whose claim was won just before `run:cancelled`
landed is called just after it (`limits/cancel-in-flight`, `NoFireAfterCancel`), which is D1's
"calls already in flight finish"; `Cancel` takes no lease, so it can land between a recovery
pass's re-check and `resume` (`limits/cancel-resume`, `NoResumeOfFinished`), where the drive's
start check returns the run cancelled without a write; two keys cannot be written atomically, so
`Cancel` and completion can both land (`limits/cancel-two-ends`, `OneEnd`); and a lowered limit
does not reach a drive already past its turn check (`limits/limit-lowered-in-flight`,
`NoFireOverLimit`).

### Findings against P14's design (L4 to L7)

Found by this extension against `docs/design/api-v1.md` as first written. Each has a
counterexample that fails under that text, and a rule the passing configurations check. The
maintainer adopted all four rules, and `docs/design/api-v1.md` states them (D1, D3, D8, recovery
dispatch, and the P14 contract). P14 implements them, with a Go test of each committed failing
before its rule was built (`agent/p14_*_test.go`), and the four configurations are regressions
in `regress/`, as L2 and L3 are: each keeps failing under the rule it replaced.

- **L4: a cancelled saga is never rolled back** (`regress/cancel-saga-marker`,
  `CancelRollsBack`). D1 has `Cancel` write `run:cancelled` on a saga too and the saga roll
  back, but `run:cancelled` is an end marker, which recovery's `Lister` filter excludes. In the
  shortest trace (13 states), a plain `Run` of a one-call saga records its call; `Cancel`, which
  read no end marker, writes `run:cancelled`; the drive, past its last check, writes
  `run:complete` second and reports the run cancelled (rule 4). Nothing rolled the call back, and
  no recovery pass will list the run again. The same holds when the drive dies between its call
  and its next check. A drive that opens the run later does roll it back (the model gives D1
  that reading), but nothing opens it. Adopted rule: rule 5. It costs one `Get` (`run:start`) in
  `Cancel`. The saga's final marker is `run:cancelled` (the maintainer's decision), so `Status`
  and `Run` report a cancelled saga as cancelled.
- **L5: the tool filter must be enforced at dispatch** (`regress/filter-request-only`,
  `FilterHonoured`). D3 journals the filter but does not say where it applies. If it only
  narrows the tools the model is offered, a turn that names a filtered-out tool (a model naming
  a tool it was not offered, or a turn recorded before a crash and replayed) is dispatched by
  name and fires (11 states, no fault). Adopted rule: rule 13.
- **L6: one round of `Get`s is not a snapshot** (`regress/status-gets`, `StatusTruthful`). D8
  does not say how `Status` reads. With one `Get` per end marker, `Status` reads `run:complete`
  (absent); the run completes; `Cancel`, which read no end marker before, writes
  `run:cancelled`; `Status` reads `run:aborted` (absent) and `run:cancelled` (present) and
  reports a completed run cancelled (17 states). Adopted rule: rule 7. The `Load` form costs one
  scan of the run (D8's `Records` count needs one anyway); the `Get` form costs at most six
  `Get`s on an ended run and three on a live one.
- **L7: a remembered skip loses a run** (`regress/not-started-remembered`, `StartedRunSettles`).
  The design reports a run with no `run:start` once per process. If the process remembers the
  skip rather than the report, a run found unstarted (a worker took its lease before the
  primary's first drive) is skipped for good once the primary starts it and dies (a liveness
  trace). Adopted rule: rule 15.
- **L8: an erased end marker is still an end** (`regress/redacted-not-end`, `StatusTruthful`).
  Erasing a finished run's `run:complete` or `run:cancelled` replaces it with a tombstone. A
  reader that decides whether a run ended by decoding the marker finds nothing to decode and
  reports a finished run started, or open for resumption. Adopted rule: a tombstone at an
  end-marker name counts as an end, decided by the row's name and never by content
  (`life-redact`), and a drive of a run holding a redacted record is refused
  (`Journal.open`). `RedEnd` is the erasure itself: the operator's tool, outside the code the
  model marks.
- **L9: an erased end marker is an end of unknown kind** (`regress/redacted-kind-from-name`,
  `StatusTruthful`). A tombstone's name, in the row and inside it, is outside the leaf hash, so
  someone with write access can rename one with no key and every root and signed head still
  verifies. A reader that took the kind of the end from that name would report a completed run as
  cancelled, or an aborted saga as completed. Adopted rule: a redacted end marker is an end whose
  kind is not read (`agent.RunEnded`, `RunStatus.EndRedacted`; Cancel reports `ErrRunEnded`,
  never the nil of an already cancelled run); only the signed redaction trail, which records the
  name at the position, says what the marker was (`bide audit redactions`, `NAME_MISMATCH`).

### Configurations

States are distinct states. The `ci` rows were measured on the CI runner (GitHub
`ubuntu-latest`, TLC's own times); the `nightly` rows on the development machine (Apple M1 Pro,
under load). Each passing configuration is also run for vacuity, and the safety configurations
run without `Timed`, so time and the processes interleave freely. The `nightly` rows raise one
budget each: two workers with an error reply and a crash, two calls with `Cancel`, the operator
with two calls, three runs with a crash, two workers with a stall, and for P14 a saga's `Cancel`
with the operator and an error reply, `Status` over a saga of two calls, the options with an
error reply, and the filter with two workers. Model 10 adds about 75 seconds of TLC time to the
pull-request job (about 55 before P14's extension; measured on the CI runner).

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `life-leased` | ci | One run of two calls, a saga (a failing call rolls it back to run:aborted): a leased primary Run and a RecoverLoop worker; an error reply and a crash of either process. | 59,742 | 2 s |
| `life-stall` | ci | One run: a leased primary Run and a worker; a lease holder stalls past its TTL and wakes; a crash. A stalled holder may resume a run that ended (limits/stall-resume-finished) and may drive beside the run's new holder (limits/stall-two-drivers); every other property holds. | 126,158 | 3 s |
| `life-paused` | ci | Two runs, one waiting for an approval and one halted, a leased primary on a third that a worker recovers; the operator approves and resolves. | 110,574 | 3 s |
| `life-cancel` | ci | Cancel (P14) under the adopted rules: run:cancelled read again once a claim is won, before the call (L2), and the first end marker in journal order is the run's verdict (L3). A leased primary, a worker, two calls, a crash. | 73,178 | 2 s |
| `life-cancel-plain` | ci | Cancel (P14) under the adopted rules, with a plain Run (no lease) and a worker; a crash. | 291,373 | 7 s |
| `pickup-split` | ci | The recovery rule since #126 (PassRule "split"): a second loop per worker visits only the runs whose lease lapsed, every interval, with a slot of its own. Two halted runs listed before a leased primary's run; the primary dies. Takeover within Bound ticks of the lapse. | 5,603 | 1 s |
| `pickup-reach` | ci | Vacuity of the pickup configurations: a dead holder's run waits after its lease lapsed (PickupNotReachable must be violated), under the rule since #126. | 267 | <1 s |
| `life-resolve` | ci | One run: a leased primary Run, one Recover pass (not RecoverLoop) and an operator resolving halts; an error reply and a crash. | 13,644 | 1 s |
| `live-pickup` | ci | PickedUp under v0.9.0's rule: a halted run listed before a leased primary's run, the primary dies; every step and the clock weakly fair. | 7,775 | 3 s |
| `life-cancel-saga` | ci | Cancel (P14) on a saga of two calls under the adopted rule (L4): a rollback request, answered by the drive's rollback and run:cancelled. A leased primary, a worker, a crash. | 99,008 | 3 s |
| `life-status` | ci | Status (D8) by Gets with the re-read (L6): a saga of one call, a plain Run, Cancel racing completion and the rollback. | 1,113 | <1 s |
| `life-redact` | ci | A finished run's end marker is erased (redacted): the run is still ended, a drive refuses it, and Status says it ended without a kind (`ended`; the kind is not read from the tombstone's name); one plain run, Cancel racing, a worker. | 3,118 | <1 s |
| `life-status-load` | ci | Status (D8) by one Load, the same scenario. | 450 | <1 s |
| `life-filter` | ci | The tool filter (D3), journaled and enforced at dispatch (L5): the primary filters call 2's tool out, a worker recovers the run passing no filter; a crash. | 6,634 | 1 s |
| `life-limits` | ci | The journaling rule (B1): a primary with a one-turn limit; a later Resume raises it (an amendment), or passes another prompt or filter (ErrConfig); a worker; a crash. | 89,248 | 3 s |
| `life-not-started` | ci | A run with no run:start: recovery skips it, reports it once per process and reads run:start again every pass (L7); the primary dies after starting the run. StartedRunSettles and PickedUp, every step and the clock weakly fair. | 4,027 | 2 s |
| `deep-two-workers` | nightly | One run: a leased primary Run and two RecoverLoop workers; an error reply and a crash. | 3,037,659 | 1 min |
| `deep-cancel-plain` | nightly | Cancel (P14) under the adopted rules, a plain Run of two calls and a worker; an error reply and a crash. | 4,065,880 | 44 s |
| `deep-leased-resolve` | nightly | One run of two calls, a saga: a leased primary Run, a RecoverLoop worker and an operator resolving halts; an error reply and a crash. | 593,326 | 7 s |
| `deep-paused` | nightly | Three runs (one waiting for an approval, one halted, a leased primary's), a worker, the operator, a crash. | 2,535,494 | 35 s |
| `deep-stall` | nightly | One run: a leased primary Run and two workers; a lease holder stalls past its TTL. | 4,515,408 | 1 min |
| `deep-cancel-saga` | nightly | Cancel (P14) on a saga of two calls under the adopted rules, an operator resolving halts: a leased primary, a worker, an error reply, a crash. | 4,230,609 | 49 s |
| `deep-status` | nightly | Status (D8, Gets and the re-read) on a saga of two calls: a plain Run, a worker, Cancel racing completion and the rollback, a crash. | 14,146,194 | 4 min |
| `deep-options` | nightly | The journaling rule (B1) and the filter: a one-turn primary, a later Resume (raise, other prompt, other filter), a worker, an error reply, a crash. | 321,358 | 4 s |
| `deep-filter` | nightly | The tool filter (D3): call 2's tool filtered out, two workers passing no filter, an error reply, a crash. | 4,657,685 | 1 min |

### Regressions and limits

Each regression restores a historical rule behind `Bug`, or a rule the design replaced, and must
fail with its property; each finding fails under the rule as it stands and flips to a regression
once the fix is adopted; each limit states behavior the design accepts. L1 was v0.9.0's rule
(`RecoverLoop`); #126 fixed it, and it is a regression. L2 and L3 were against D1's original
text; D1 adopted both rules, so they are regressions of the rules it replaced, and P14 implements
them. B1's regressions are the code before P14, in which a drive runs under its own caller's
options. L4 to L7 were findings against P14's design as first written; their rules are adopted, P14 implements them, and they are regressions (above).

| Config | Group | The rule or behavior | Expected | Trace |
|---|---|---|---|---|
| `regress/no-recheck` | regress | #114: recovery checked the end markers when it listed a run, not again under the lease; a run the primary finished in between was handed to resume (Bug = "NoRecheck"). | `NoResumeOfFinished` | 16 states |
| `regress/no-recheck-stall` | regress | #114 as TestHA_MultiProcessStallPastTTL caught it: the primary stalls past its TTL, the worker takes the run over and finishes it, and the worker's next pass, which listed the run before, resumes it (Bug = "NoRecheck"; no crash). | `NoResumeOfFinished` | 18 states |
| `regress/shared-holder` | regress | #58 finding 4: Lease claimed under the bare WithLeaseHolder name, which AcquireLease takes as a renewal: a worker's recoverer and its primary under one name both drive the run (Bug = "SharedHolder"). | `OneDriverPerEpoch` | 7 states |
| `regress/shared-holder-stall` | regress | #58 finding 4 in the HA harness: a worker stalls holding a run, a restarted worker under the same name renews the stalled worker's live lease and drives the run (Bug = "SharedHolder"). | `OneDriverPerEpoch` | 11 states |
| `regress/no-abort-marker` | regress | #31: a saga whose rollback finished recorded no run:aborted, so every pass re-drove it (Bug = "NoAbortMarker"). | `EndMarked` | 11 states |
| `regress/record-under-ctx` | regress | #58 finding 1: the SQL stores recorded a step's result under the drive's context, so a drive whose lease was lost while the effect ran dropped the result (Bug = "RecordUnderCtx"). | `OutcomeRecorded` | 12 states |
| `regress/skip-when-busy` | regress | #58, RecoverLoop's first version: a pass that found every slot busy stopped, and the next began from the top, so runs listed after halted ones starved (Bug = "SkipWhenBusy"). | `PickedUp` (liveness) | 25 states |
| `regress/pickup-halted-pile` | regress | L1, fixed by #126: v0.9.0's RecoverLoop (PassRule "all") visits every unfinished run in id order, halted ones included, so a dead holder's run listed after two halted runs is taken over more than Bound ticks after its lease lapsed. | `BoundedPickup` | 20 states |
| `regress/replay-finished` | regress | c6deb766: a drive of a finished run asked the model for another turn, whose calls have new tool-use ids (Bug = "ReplayFinished"). | `FinishedFinal` | 18 states |
| `regress/cancel-turn-check` | regress | L2, the rule D1 replaced: run:cancelled checked only when a drive starts and at turn boundaries; a drive past its check claims and fires after Cancel landed (CancelRule "turn"). | `CancelFinal` | 10 states |
| `regress/cancel-verdict` | regress | L3, the rule D1 replaced: Cancel reads no end marker, the run completes, Cancel writes run:cancelled and reports the run cancelled (VerdictRule "none"). | `VerdictAgreement` | 12 states |
| `regress/options-from-caller` | regress | B1, the code before P14: a recovery drive passes no options and runs the agent's defaults, so a tool the run filtered out fires after the primary dies (Api.opt "caller"). | `FilterHonoured` | 19 states |
| `regress/limits-from-caller` | regress | B1, the code before P14: a later Resume runs under its own prompt, and a recovery drive under the agent's default limit, not the run's (Api.opt "caller"). | `RunOptionsDurable` | 8 states |
| `regress/not-started-every-pass` | regress | The reporting the design rules out: a run with no run:start reported on every pass (Api.notStarted "every"). | `NotStartedOnce` | 14 states |
| `findings/pickup-lapsed-first` | finding | L1, a rejected fix: each pass takes the runs whose lease lapsed first. A lease that lapses while a pass walks the halted runs still waits for the next pass. | `BoundedPickup` | 20 states |
| `regress/cancel-saga-marker` | regress | L4: D1 as written, Cancel writes run:cancelled on a saga too; recovery excludes the run, so a saga cancelled while no drive will reach a check (or completed after the marker) is never rolled back (Api.sagaCancel "marker"). | `CancelRollsBack` | 13 states |
| `regress/filter-request-only` | regress | L5: the tool filter only narrows Request.Tools; a turn naming a filtered-out tool is dispatched and fires (Api.filter "request"). | `FilterHonoured` | 11 states |
| `regress/status-gets` | regress | L6: Status by one Get per end marker reads run:complete before the run completes and run:cancelled after Cancel lands, and reports a completed run cancelled (Api.status "gets"). | `StatusTruthful` | 17 states |
| `regress/redacted-kind-from-name` | regress | L9: a reader that takes the kind of an erased end marker from the tombstone's name, which is outside the leaf hash, reports a redacted run as completed, aborted or cancelled by a name a rename can change (Bug "RedactedKindFromName"). | `StatusTruthful` | 1,745 states |
| `regress/redacted-not-end` | regress | L8: a reader that decides a run has ended by reading the end marker's content sees an erased marker as no marker, and Status reports a completed, then redacted, run as started (Bug "RedactedNotEnd"). | `StatusTruthful` | 866 states |
| `regress/not-started-remembered` | regress | L7: recovery remembers a run it found with no run:start and skips it for good; the primary starts the run after that pass and dies (Api.notStarted "remember"). | `StartedRunSettles` (liveness) | a lasso |
| `limits/stall-resume-finished` | limit | #114's documented residual: a worker stalls past its TTL between the re-check and resume; the primary takes the lapsed lease and finishes the run; the worker wakes and resumes it. | `NoResumeOfFinished` | 18 states |
| `limits/plain-run-resume-finished` | limit | #114's other residual: a plain Run holds no lease, so it can finish the run between a worker's re-check and resume. | `NoResumeOfFinished` | 15 states |
| `limits/cancel-resume` | limit | Cancel takes no lease, so it can land between a worker's re-check and resume; the drive's start check then returns the run cancelled without a write. | `NoResumeOfFinished` | 9 states |
| `limits/stall-two-drivers` | limit | Leases are not fenced: a holder that stalls past its TTL wakes still driving, beside the run's new holder, until its renewer notices. | `OneLiveDriver` | 9 states |
| `limits/cancel-in-flight` | limit | Cancel cannot stop a call already past its check: under the adopted rules a claim won just before run:cancelled lands fires just after it (NoFireAfterCancel is the literal form). | `NoFireAfterCancel` | 10 states |
| `limits/cancel-two-ends` | limit | Two keys cannot be written atomically (A1): Cancel and completion can both land; the first in journal order is the verdict (VerdictAgreement holds in life-cancel). | `OneEnd` | 12 states |
| `limits/limit-lowered-in-flight` | limit | A limit amendment binds the drives that load the run after it: a later Resume lowers the limit while a plain primary is past its turn check, and the primary's call fires past the new limit. | `NoFireOverLimit` | 14 states |

### Keeping model 10 and the code in step

The mechanisms of section 6 of the plan, as they apply here:

- **Unmodelled: the re-sign of a waiting run.** After a drive ends at an approval or a halt,
  `recoverRun` calls the store's `Reanchor` (or `WithReanchor`'s function), which signs and
  publishes a tree head and writes nothing to the journal. The model has no head or anchor state,
  and the call is not a driver transition: it neither writes an entry nor changes the lease, so
  at-most-once, lease exclusion and no-resume-of-an-ended-run are untouched. It does hold the lease
  a little longer (bounded by `WithReanchorTimeout`), which the model, a safety model, does not
  check for starvation.
- **The model-code map** above names the Go function behind every label, checked by review (the
  plan's adversarial review gate) until trace validation lands.
- **Regressions.** Every historical bug of this layer that the model can state is a `Bug` value
  and a configuration in `regress/` that must keep failing; a change that makes one pass means
  the model lost the behavior. The two scenarios of the HA harness (`no-recheck-stall`,
  `shared-holder-stall`) are steered to their shape with a `CONSTRAINT` in `LifecycleMC.tla`.
- **The path rule.** The map's rows are marked regions (in `agent/recovery.go`, `agent/lease.go`,
  `agent/loop.go`, `agent/saga.go`, `agent/halt.go` and `agent/journal.go`), so a pull request
  that changes one changes `spec/tla/lifecycle/` or carries a `Protocol-Impact` override, and the
  Models job checks this model whenever it changes. Code outside the marked regions that the
  model depends on (`agent/runstart.go`, the stores' `Leaser` and `Lister`) is held by review.
- **Built (M4, #125):** the region markers, the path rule and `TestProtocolVocabulary`; see
  [Keeping the code and the models in step](#keeping-the-code-and-the-models-in-step).
- **Not built yet** (the plan's M3, for every model): trace validation (`bidetrace` hooks,
  `tracestore`, a trace spec per model) and the counterexample-to-test helper
  (`agent/internal/interleave`). For this model, the hooks would be `recoverRun` (acquire, `runEnded`, `resume`, release), the end-marker
  writes, `renewLoop`'s `ErrLeaseLost`, and P14's `Cancel` and `run:cancelled` checks; the
  multi-process HA harness is the natural producer.
- **Findings need Go tests before their fixes**, as for every model: L1's is
  `TestRecoverLoop_TakesOverALapsedLeaseWithinAnIntervalBehindHaltedRuns` (`agent/recovery_test.go`,
  committed failing before #126's fix), which measures a takeover behind halted runs against the
  interval. For P14, each counterexample above becomes a test of section 10.1's list: L2's and
  L3's (`Cancel` on a live run), L4's (`Cancel` on a saga, with rollback), L5's and B1's (a budget,
  prompt and filter passed per run survive `RecoverLoop`; a limit amendment is journaled; other
  mismatches are `ErrConfig`; principal restored), L6's (`Status`), L7's and
  `not-started-every-pass` (a not-started run is skipped and reported once), each failing before
  the rule it checks is built.
- **P14's markers.** P14's steps (`DStart`, `DAmend`, `DTurn`, `DPost`, `DVerdict`, `CGet`,
  `CIns`, `CRead`, `CReq`, `SPick`, `SStart`, `SGet`) have their `// protocol:lifecycle begin ...
  end` regions (`agent/runplan.go`, `agent/loop.go`, `agent/endmarker.go`, `agent/cancel.go`), and
  modelsync holds them to the model like every other row.

## Model 11: delegation, sub-run authority and saga trees

`delegation/Delegation.tla` checks what model 9 treats as a black box: a call that runs another
agent's run. It covers `audit.AttenuatingSubAgent` and the sub-agent tool it wraps, programmatic
sub-runs (`RunInfo.SubRunFor`, #127), and a saga's rollback through the whole tree. The claim
protocol under each call is model 1's, and one turn's sibling calls are model 9's. Here the
calls of a run go one after another, as in an errgroup with a limit of one, and a sub-run is a
nested drive.

### What is modelled

- **A tree of runs** (`Tree`, from `DelegationMC.tla`). Each run is one turn of calls of four
  kinds:
  - a compensable side effect with an attempt marker;
  - a tool that fails;
  - a delegation (`AttenuatingSubAgent` over a sub-agent's run);
  - a tool that starts a programmatic sub-run. It may itself be a retry-safe compensable write,
    and it declares the agent the rollback uses (`WithSubRuns`: the same store, none, or
    unusable).
- **Grants.** A grant is an id that names its chain, a subject, its parent, and an expiry on a
  discrete clock. A drive binds a root grant (`P`), none, or the wrong one (`W`). After `P`
  expires, the operator binds a live one (`P2`). A child grant is minted from the bound grant,
  checked, and journaled (`RecordGrant`). On resume it is reused only after its subject, its
  parent (the signature and narrowing checks), and its expiry are checked. A delegation with no
  grant bound journals the ungranted marker. `CallGuard` refuses every call of a delegated
  sub-run once its grant has expired.
- **Refusals.** Unrecorded refusals are a storage error, a resume under other authority, minting
  from an expired bound grant, and minting onto a sub-run with records but no authority. Recorded
  failures are a journaled grant for another subject, an expired journaled grant (F2), and a
  child grant the `AttenuateFunc` gives another subject or a past expiry.
- **The loop's rules.** An Unrecorded refusal does not cut off later calls. A halt or a lost
  outcome sets the saga's `halted` flag, which also holds when it is joined with an Unrecorded
  refusal (bug 8). A sub-run that stopped short of a verdict records nothing
  (`subRunUnfinished`). A saga step's failure is a `StepSagaFail`, and the drive returns the
  held refusals and halts joined.
- **Programmatic sub-runs.** In a saga's tree (inherited through plain runs), the link is
  written before the sub-run records anything. A sub-run on another store is refused, and so is
  one started after its call returned. An ID from another call's scope is refused.
- **The rollback** (`rollbackRun`). Failed calls are handled first, then every call in reverse.
  It recurses into a delegation through `bindRollback` and `BindRollback`, which rebinds the
  journaled grant and identity or no grant. It walks a call's linked sub-runs latest first, with
  the declared agent, or with no tools, which lists their writes. It compensates as a memoized
  step. It re-runs a retry-safe compensable call that has no result, and reloads the links
  afterward. A stopped rollback is resumed by a later drive.
- **Faults**, each with a budget:
  - a crash at every step: the journal stays, and the stack, held errors and flags are lost;
  - an error reply on the wrapper's leaves, a link or a compensation record (A3: committed or
    not);
  - a transient read error of a sub-run's journal;
  - a lost outcome;
  - a drive bound to the wrong authority;
  - the clock.

  The operator binds the authority the last refusal asked for. It is strongly fair in the
  liveness configurations.

Abstracted away:

- approvals (model 1b);
- the claim's races (model 1);
- middleware and sibling concurrency (model 9);
- model turns beyond one;
- the token budget;
- sessions;
- stores: the model has one store. A sub-agent outside a saga may journal to another store than
  its root; its checks (`ECx`) read the root's markers from the root's store (`runPlan.rootStore`,
  carried in the run context), which the model does not distinguish. That cross-store read is
  covered by Go tests (`TestReview138b_CrossStoreSubRunIgnoresRootCancel`).

### Model-code map

Each label is one atomic step. Files are `audit/delegate.go` (A), `agent/subagent.go` (U),
`agent/loop.go` (L), `agent/saga.go` (S), `agent/runctx.go` (R), `agent/keys.go` (K),
`agent/budget_tree.go` (B), `agent/toolexec.go` (T), `agent/endmarker.go` (E) and
`internal/toolhook/toolhook.go` (H).
Every row but the no-code list has a `// protocol:delegation begin ... end` region. The no-code
list holds the driver, the faults, the tool's own code, and the side effect's claim and call,
which are models 1 and 9.

<!-- modelsync: no-code delegation Idle Back EMark EFire ERes SRun SRet SWrite SLateRet Tick WrongAuth FixAuth Crash CancelRoot -->
<!-- modelsync: map delegation -->
| Label | Go |
|---|---|
| `DOpen` | S `runSagaWithTelemetry`: `sagaFailure` (an aborting saga goes to its rollback); L `Agent.runLoop`'s open and resume gate (model 9's `DOpen`, `DGate`) |
| `DNext` | L the goroutine's `gctx.Err()` and `halted.Load()` checks: a call after a halt does not start |
| `DGuard` | T the base handler's `toolhook.CallGuard` (H), whose refusal it wraps in `guardRefusal`; A `init`'s guard: a call under an expired delegated grant is refused, recorded |
| `DgRead` | A `attenuatingSubAgent.Call`'s run scope and `journaledAuthority`; `storageFailure`, `authorityErr`, `unrecorded`; the checks of an ungranted, a legacy, a foreign-subject, a wrong-parent or an expired journaled grant |
| `DgUng` | A `Call` with no grant bound: the `audit:delegation:ungranted` marker |
| `DgMint` | A `Call`'s mint: the bound grant's expiry, `t.narrow`, the subject, `CheckAttenuation`, the child's expiry |
| `DgRec` | A `SignGrant`, `RecordGrant` (a failure is Unrecorded) |
| `DgRun`, `DgRet` | A the rebound identity and `grantCarrier` (`delegated`) through `bindDelegated`, which also clears the rollback grants (`withRollbackScope`); U `subAgentTool.Call` (the sub-agent's `drive`, as a saga in a saga; `subRunUnfinished`) |
| `SStart` | K `checkRunID`; R `derivedRunID`, `stepRunName`, `withRunContext`'s `sagaTree`; `linkSubRun`'s other-store refusal (`sameStore`) |
| `SLink` | R `linkSubRun`'s `subRunLinkStep` write; L `Agent.runLoop`'s call of it |
| `DClass` | L the goroutine's deferred hold (Unrecorded, `halted` for a joined halt or lost outcome) and the classification through `subRunUnfinished`; U `subRunUnfinished`; H `Unrecorded` |
| `SLate` | L `started.callReturned()`; B `callUsage.callReturned`; R `linkSubRun`'s `returned` check |
| `DRb`, `DRbEnd` | S `runSagaWithTelemetry`'s rollback, `Agent.rollback` (`run:aborted`) |
| `DEnd` | L the drive's return: the refusal joined with a held pause or halt |
| `RbOpen`, `RbLoop` | S `rollbackRun`: its `History`, `subRunLinks`, the failed calls first, then every call in reverse |
| `RbSub`, `RbSubRet` | S `walkSubRuns`, `rollbackSubRun`, `declaredSubRunAgent`, `subRunLinks`; U `subRunAgentFor` |
| `RbBind`, `RbRec`, `RbBindRet` | U `bindRollback`, `asSubAgent`; H `RollbackBinder`; A `BindRollback`, `checkChild`, `withoutGrant`, `rollbackParents` (the acting grant and those bound with `WithRollbackGrants`: D1's fix, `ChainBind`), `bindDelegated` (the `delegated` mark kept: D2's fix, `GuardRerun`), `withRollbackScope`; S the recursion into the sub-agent's run, whatever its result (D3's fix, `RecurseFailed`) |
| `RbComp` | S the memoized `sagaCompensateStep` |
| `RbRe`, `RbReRun`, `RbReRet`, `RbReW` | S the re-run of a retry-safe compensable call through `toolH` and `callTool`, and the links reloaded after it; a re-run the guard refused (`guardRefusal`) is listed as an unknown outcome (D2's fix) |
| `ECx` | E `cancelSeen` and `rootCancelled` (the tree root's `run:cancelled` and rollback request, for a sub-run: `runPlan.root`, `treeRootID`, read from the root's store, `runPlan.rootStore`), called by `postClaim` once a claim is won; `recordNotStarted` (#138 review) |
| `Idle`, `Back`, `Tick`, `WrongAuth`, `FixAuth`, `Crash`, `CancelRoot` | the root's drives and the environment (`CancelRoot`: P14's `Cancel` of the root) |
| `EMark`, `EFire`, `ERes` | a side effect's claim, call and outcome (models 1 and 9) |
| `SRun`, `SRet`, `SWrite`, `SLateRet` | the tool's own code: `Run` (a saga or not) of its `SubRunFor` ID, and its own write |

### Properties

| Property | Kind | Statement |
|---|---|---|
| `AuthorityNarrows` | invariant | A child never acts (fires a write, or compensates one) with authority its delegation did not grant. No call of a delegated sub-run reaches its tool after the grant expired. |
| `RollbackSound` | invariant | Once the root's rollback finished (`run:aborted`), every write still in place anywhere in the tree is listed. It is listed itself in `Uncompensated` or `UnknownOutcome`, or a call above it is in `Uncompensated`. |
| `RollbackUnderGrant` | invariant | A compensation in a delegated sub-run runs under the authority the sub-run journaled, which is the one its write fired under. |
| `HaltPropagates` | invariant | In a saga, no call starts after a call of the same drive returned a halt or a lost outcome, alone or joined with an Unrecorded refusal, from anywhere below it. |
| `NoForgedSubRun` | invariant | A sub-run runs only under an ID derived from its own call, while the call is open. |
| `NoFalseFailure` | invariant | A delegation is recorded as failed only for a permanent cause, never for a storage error or a resume under other authority. |
| `UnrecordedContinues` | liveness | A run stopped by Unrecorded refusals completes, aborts or halts for a human once the operator binds the authority they ask for. |
| `RollbackEnds` | liveness | A failed saga's rollback reaches its end. |
| `NoFireAfterRootCancel` | invariant | No write anywhere in the tree fires once the check after its claim read the root's `run:cancelled` (P14's `Cancel` of the root, `CancelRoot`, at any step; #138 review). A write whose check came before the `Cancel` may still fire: a call in flight, as model 10's `CancelFinal` allows. |
| `NoFireAfterExpiry` | invariant (limit) | The literal form: no write fires after its grant expired. |

### Configurations

Times are TLC's own on the development machine (Apple M1 Pro). Each passing configuration is
also run for vacuity. The model states the rules of `main` after #133: every configuration but
the D1 to D3 regressions sets `Fix` to all three fixes. The `ci` set (regress,
finding and limit configurations included, with vacuity runs and JVM starts) takes about
45 seconds (36 for the `ci` group with its vacuity runs, 9 for the 18 `regress`, `finding` and `limit` configurations at four at a time) on the development machine.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `deleg-faults` | ci | A saga delegates under `P`, then fails. It covers mint, reuse on resume and `BindRollback`, with a crash, an error reply, a read error, a wrong binding, and `P` expiring. | 54,939 | 1 s |
| `deleg-ungranted` | ci | The same with no grant bound: the ungranted marker, and a resume under a grant refused. | 10,035 | <1 s |
| `deleg-expiry` | ci | A child grant that expires: `CallGuard`, the expired journaled grant (F2), and `BindRollback` with no expiry check, with a crash. | 1,234 | <1 s |
| `nested` | ci | A delegation inside a delegation, with a crash, a read error, and `P` expiring. | 17,902 | <1 s |
| `halt` | ci | The child's turn holds an Unrecorded refusal joined with a lost outcome, with a crash. | 2,864 | <1 s |
| `subruns` | ci | Programmatic sub-runs that are declared, undeclared, and declared on another store, with a crash and an error reply. | 2,398 | <1 s |
| `sub-long` | ci | A tool-use ID longer than `encodeID`'s limit (B1). | 209 | <1 s |
| `sub-store` | ci | A saga's sub-run on another store is refused (B2). | 121 | <1 s |
| `sub-late` | ci | A sub-run started after its call returned is refused. | 130 | <1 s |
| `plain-tree` | ci | A plain sub-run's sub-run, three levels (B3), with a crash and an error reply. | 1,583 | <1 s |
| `rerun` | ci | The rollback re-runs a call that never ran, which starts a sub-run, and its outcome may be lost (B4). | 584 | <1 s |
| `live-unrec` | ci | `UnrecordedContinues` and `RollbackEnds` with a read error, an error reply, a wrong binding, and `P` expiring. | 5,321 | 1 s |
| `fix-d1-chain` | ci | D1's tree with the fixes, with both liveness properties. | 657 | <1 s |
| `fix-d2-guard` | ci | D2's tree with the fixes, with a crash. | 1,118 | <1 s |
| `fix-d3-recurse` | ci | D3's tree with the fixes, with a crash. | 343 | <1 s |
| `fixes-all` | ci | D1 to D3 in one tree: a delegation under `P`, then, after `P` expired, D3's plain sub-run and D2's delegation under `P2`, with every property. Each fix left out fails it (`RollbackEnds`, `AuthorityNarrows`, `RollbackSound`). | 1,348 | 1 s |
| `cancel-tree` | ci | P14's `Cancel` of the root of nested delegations at any step, with a crash: every run of the tree reads the root's cancellation after a won claim (`NoFireAfterRootCancel`). | 834 | <1 s |
| `cancel-tree-saga` | ci | The same in a saga tree, with `RollbackSound`. | 1,429 | <1 s |
| `deep-deleg` | nightly | The saga delegation under every fault, two of each, with a child grant expiring at tick 2. | 1,310,328 | 1 min |
| `deep-nested` | nightly | Nested delegations under two crashes and every other fault. | 1,477,591 | 1 min |
| `deep-halt` | nightly | Halt propagation with three crashes, two error replies and two read errors. | 141,806 | 2 s |
| `deep-two` | nightly | Two delegations with D1's fix, `P` expiring between them, and every fault. | 8,487,708 | 2 min 29 s |
| `deep-subruns` | nightly | Programmatic sub-runs under three crashes and three error replies. | 40,197 | 1 s |
| `deep-plain-tree` | nightly | The three-level plain tree with a sub-agent at its bottom, D3's fix, crashes and error replies. | 48,249 | 1 s |
| `deep-rerun` | nightly | The rollback's re-run in a delegated sub-run that starts a sub-run, with D2's fix, the grant expiring, lost outcomes and crashes. | 143,739 | 1 s |
| `deep-live` | nightly | Both liveness properties over nested delegations, with every fault. | 489,114 | 2 min |

Regressions. Each must fail with its property, and passes with its `Bug` value set to `"none"`
(the D1 to D3 ones: with its fix put back in `Fix`):

| Config | The historical rule | Expected | Trace |
|---|---|---|---|
| `regress/hidden-halt` | #117 final review, bug 8 (rev117e audit 1): an Unrecorded refusal joined with a lost outcome did not set `halted` (`HiddenHalt`). | `HaltPropagates` | 66 states |
| `regress/storage-recorded` | rev117e audit 2: a store error on the delegation's authority was recorded as its failure (`StorageRecorded`). | `NoFalseFailure` | 38 states |
| `regress/mint-on-records` | rev117e audit 3: a grant was minted onto a sub-run with records but no journaled authority, and the rollback compensated those records under it (`MintOnRecords`). | `RollbackUnderGrant` | 32 states |
| `regress/foreign-bind` | rev117e audit 4: `BindRollback` did not check the subject, and compensated under another delegation's grant (`ForeignBind`). | `AuthorityNarrows` | 18 states |
| `regress/no-bind` | R117-4: the rollback walked a wrapped sub-run under the parent's authority (`NoBind`). | `RollbackUnderGrant` | 37 states |
| `regress/expired-unrecorded` | round 5, F2: an expired journaled grant was Unrecorded, which no binding puts right, so the saga stopped on every drive (`ExpiredUnrecorded`). | `UnrecordedContinues` | 28 states |
| `regress/no-call-guard` | round 5, F3: expiry was checked only at mint and reuse, so the sub-run's calls ran past it (`NoCallGuard`). | `AuthorityNarrows` | 45 states |
| `regress/wrong-auth-recorded` | round 3, item 3: a resume under other authority was recorded as a failure (`WrongAuthRecorded`). | `NoFalseFailure` | 28 states |
| `regress/mint-foreign` | round 3 (b): an `AttenuateFunc` could set another subject (`MintForeign`). | `AuthorityNarrows` | 14 states |
| `regress/b1-long-id` | #127 S1 review, B1: links looked up by the raw tool-use ID missed a long ID's digest (`B1`). | `RollbackSound` | 33 states |
| `regress/b2-other-store` | B2: a saga's sub-run journaled to another store, which the rollback did not read (`B2`). | `RollbackSound` | 35 states |
| `regress/b3-plain-link` | B3: links were written only when the call's own run was a saga (`B3`). | `RollbackSound` | 50 states |
| `regress/b4-rerun-links` | B4: after a re-run with an unknown outcome, the links were not reloaded (`B4`). | `RollbackSound` | 39 states |
| `regress/late-start` | #127 review (c): a sub-run started after its call returned was accepted (`NoReturnedCheck`). | `NoForgedSubRun` | 9 states |
| `regress/no-root-cancel` | #138 review, findings 2 and 3: a sub-run read only its own `run:cancelled`, which the root's `Cancel` never writes, so its write fired after `Cancel(root)` returned (`NoRootCancel`). | `NoFireAfterRootCancel` | 90 states |
| `regress/d1-rotation` | D1, fixed in #133: each journaled grant was verified against the one grant bound now (`Fix` without `ChainBind`). | `RollbackEnds` | 745 states |
| `regress/d2-rerun-expired` | D2, fixed in #133: `BindRollback` dropped the `delegated` mark, and the re-run called the tool after expiry (`Fix` without `GuardRerun`). | `AuthorityNarrows` | 201 states |
| `regress/d3-plain-deleg` | D3, fixed in #133: a sub-agent call with an error result was skipped (`Fix` without `RecurseFailed`). | `RollbackSound` | 51 states |

Accepted limit: `limits/fire-in-flight`. `CallGuard` is asked when a call reaches its tool, so a
tool entered before the grant expired may fire after it (`NoFireAfterExpiry`).
`AuthorityNarrows` states the guarded form.

### Findings

Found by this model on `main` at `635e7c0` (#127 merged), and fixed in #133, which adopted all
three fixes and holds their Go tests (`audit/zz_model11_test.go`). Each is now a regression
(`regress/`, `Fix` without its fix), and every other configuration runs with all three.

- **D1: a saga whose delegations were minted under two bound grants can never finish its
  rollback** (`regress/d1-rotation`, `RollbackEnds`).
  - `BindRollback` verifies each journaled grant against the one grant bound now.
  - Minting from an expired bound grant is refused with "bind a live one and drive again". A
    saga that delegated under `P`, and then under the live `P2`, has two delegations, and no
    single binding verifies both. The walk stops at the first that does not match, latest
    first, whichever grant is bound.
  - The test is `TestModel11_D1_RollbackAcrossRotatedGrants`. It rotates the root grant between
    drives and re-drives under each grant in turn; the rollback never finishes.
  - Fix (`ChainBind`): the caller binds every grant the saga minted under, beside the
    current one, and `BindRollback` verifies a journaled grant against the one it was minted
    from.
  - A grant never bound stays refused, which keeps `TestR117_BindRollbackRefusesAForeignParent`.
    A fix that only checks the signature would break that test.
  - The maintainers adopted this rule (multi-grant binding): `audit.WithRollbackGrants` binds the
    earlier grants beside the acting one, and `BindRollback` verifies each journaled grant against
    the bound grant its `ParentRef` links to (`rollbackParents`).
  - The model abstracts signers: a grant's chain is its id, and `ChainOK` stands for the signature
    and narrowing checks under the parent's signer. Key rotation (the earlier grant signed with an
    older key, each bound grant carrying its own signer) and a bound grant under the wrong signer
    are covered by the Go tests (`TestModel11_D1_RollbackAcrossRotatedKeys`,
    `TestModel11_BindRollbackScope`), not by the model.
- **D2: the rollback's re-run calls a tool after the delegation's grant expired**
  (`regress/d2-rerun-expired`, `AuthorityNarrows`).
  - `BindRollback` rebinds the journaled grant with `WithGrant`, which drops the `delegated`
    mark, so `CallGuard` passes every call under it.
  - A compensation needs that, because F2 lets a rollback compensate after expiry. But the
    re-run of a retry-safe compensable call with no result goes through the base handler and
    calls the tool, which is a forward act.
  - The test is `TestModel11_D2_RollbackRerunAfterGrantExpiry`. The sub-run's own rollback,
    under the delegated grant, is refused for the same call, and the parent's walk then calls
    the tool.
  - Fix (`GuardRerun`): `BindRollback` keeps the `delegated` mark, which `Compensate`
    does not consult. A re-run that `CallGuard` refuses is listed in `UnknownOutcome`, and the
    walk goes on. Without that listing the rollback would stop for ever.
- **D3: a sub-agent's writes in a plain sub-run of a saga are skipped**
  (`regress/d3-plain-deleg`, `RollbackSound`).
  - A plain run (`Run` of a `SubRunFor` ID, which #127 allows in a saga's tree) records a
    sub-agent call that failed as an error result.
  - `rollbackRun` skips a call with an error result before it recurses into a sub-agent. The
    sub-agent's run had written and then failed (a model error, or an expired journaled grant),
    so its write is neither compensated nor listed.
  - The test is `TestModel11_D3_FailedSubAgentInPlainSubRunSkipped`.
  - Fix (`RecurseFailed`): recurse into a sub-agent call whatever its result, as the function's
    comment already says. Every sub-agent call of the model is a delegation (`SubAgentCall`): with
    no grant bound, `AttenuatingSubAgent` is the plain `SubAgent` it wraps, so the fix covers both,
    as the code's `asSubAgent` does.

### Keeping model 11 and the code in step

- **The map** above, with its `// protocol:delegation` regions in `agent/`, `audit/` and
  `internal/toolhook/`, checked by `modelsync`. A pull request that changes one changes
  `spec/tla/delegation/` (the path rule), so the Models job checks this model on it.
- **Regressions** for every historical bug of #117's delegation rounds and #127's S1 review
  that the model can state, each a `Bug` value.
- **No vocabulary block.** The plan asks for one for the claim records only (section 6.2).
  This model's records (the grant leaf `audit:grant:`, the ungranted marker, the `@subrun/`
  link and the saga records) are named in the map.
- **Not built yet** (M3): trace validation. The hooks would be `Call`'s refusals and leaves,
  `linkSubRun`, `bindRollback` and the walk's steps.

## Model 12: sessions

`sessions/Sessions.tla` checks agent sessions (`agent/session.go`): what a turn is, how the
shared history is written and read, and what happens when handles, workers and processes send
on one session at once, crash, retry, or are redelivered a message. It is a model of its own;
the claim protocol inside a turn is model 1's, the spend records model 8's, the end markers
model 10's.

### What a session is

- **Each `Send` or `SendOnce` is its own run, and the history is shared.** A turn runs under
  its own run ID (`"<id>>@turn/<n>"` for `Send`, `"<id>>@event/<encoded key>"` for `SendOnce`),
  whose journal holds the turn's model calls and tool calls and resumes it after a crash. The
  run is seeded with the conversation so far: the (input, answer) pairs of the turns recorded
  before it. Tool calls are not carried into later turns.
- **The session's journal** (`"<id>>@session"`) holds `start/<n>` (which message started Send
  turn n: an exclusive claim, first writer wins), `from/<turn run>` (the number of recorded
  turns, and their chained digest, the turn was seeded with, journaled before its first model
  call), and `turn/<n>` (the completed turn: input, answer, key, run, claim). The history is the
  `turn/<n>` records in index order.
- **Handles.** A handle (`*Session`) holds a copy of the journal's state: its turn and start
  counts, the open Send turn, and the keys answered. Its mutex is held while the session
  journal is read or written, never while a turn's run is in progress. A handle that loses a
  start claim reloads and tries once more; `SendOnce` reloads before running an unseen key.
- **Resuming.** `Recover` and `RecoverLoop` skip session runs. A turn cut off by a crash resumes
  when its message is sent again: the same `Send` (while a Send turn is open, another message
  is `ErrConfig`), or the redelivered `SendOnce`. The resumed run is seeded from its `from/`
  record.
- **The budget.** `WithTokenBudget` and `WithMaxTurns` apply per turn (per run), not per
  session. A drive counts the journal's spend when it loads, then its own calls and the
  records of other drivers it takes.

### What is modelled

- **Callers** send one message each through a handle, and send it again after an error, a
  pause or a crash, until it is answered or the error is final (a budget stop, a cancellation,
  a key reused with other text). Callers with one message are one delivery: once one is
  answered, the others stop (the queue stops redelivering). Several callers may share one
  handle; handles live in processes.
- **The session journal**: `start/<n>`, `from/<run>`, `turn/<n>`, each written with `store.Do`
  (first writer wins), and each write may get an error reply that committed or did not (A3).
- **A turn's run**, abstracted to what the session depends on: `run:start`'s input (an
  unfinished run driven with another input is `ErrConfig`, #70), its model calls (each a
  first-writer `@llm/<i>` record of the transcript the call was seeded with), the budget
  check before each call, and `run:complete`, whose answer a later drive gets only if it gives
  the input `run:start` recorded (`completedAnswer`, `checkFinishedStart`; another input is
  `ErrConfig` since #137, and before it, behind `Bug = "DoneAnyInput"`, any input got it). A
  drive may pause before its first call.
- **Run IDs** as strings: the scheme since #86, and the old one (`"<id>/t<n>"`,
  `"<id>/e/<key>"`) behind `Bug`, so a collision is a configuration's choice of names.
- **P14's `Cancel`** of a turn's run (D1): `run:cancelled`, read when a drive starts and at each
  turn boundary.
- **Faults**: error replies on the session journal, process crashes (every caller of the
  process is cut off and redelivered; its handles reopen from the journal; a drive in flight is
  gone), pauses, and `Cancel`. Leases: under S4's rule (`TurnLease`, the code since #137) a
  drive holds the turn run's lease, and a crashed holder's lease lapses (its TTL and a stalled
  holder are model 10's); recovery skips session runs. `TurnLease = FALSE` is the code before
  #137, when a turn's run held none.

Abstracted away: the claim protocol and tool calls inside a turn (model 1, model 9), spend
records and late spend beyond the count the budget sees (model 8), the race between
`run:cancelled` and `run:complete` (model 10's L3 rule), sub-agents in a turn (model 11),
encodings and digests (the chained digest is equality of record identities), `Status` (a turn
run's status says nothing the session reads), and `Recover` (it skips session runs; P14's
design lists `session_turn` among `ResumeAgent`'s kinds, which this model does not check).

### Model-code map

Each label is one atomic step: one store round trip, or one read and the local decision after
it. Function names are those of `main` after #130; `S` is `agent/session.go`, `K` is
`agent/keys.go`.

<!-- modelsync: no-code sessions Idle Fail SWGet SWPut Crash -->
<!-- modelsync: map sessions -->
| Label | Go |
|---|---|
| `Open` | S `Agent.Session` and `reload`: a handle loaded from the journal (after a restart, a fresh one) |
| `SCheck`, `SDo` | S `startTurn`: the open-turn check (S1's fix reads the journal again first), `closeIfCancelled` (rule 16: a cancelled turn recorded closed), the claim (`newClaim`, `store.Do` of `start/<n>`), the lost-claim reload and the second try |
| `SRb` | S `rollbackTurn`: a cancelled saga turn's rollback, `driveRun` under the turn lease with `s.mu` released; `startTurn` reloads after it. Over a store with no `Leaser`, `s.mu` stays held across it (#138 round 4): callers on that handle cannot interleave with it, a subset of the model's behaviours |
| `KLook` | S `SendOnce` and `keyedTurn`: the reload of an unseen key, the recorded answer, the input check |
| `Seed`, `FDo`, `FReload` | S `turnSeed`: `store.Do` of `from/<run>`, the reload when it names more turns than the handle holds |
| `DLoad`, `DCall`, `DDone` | S `driveRun`: a finished run (`completedAnswer`) answers only the input its `run:start` recorded, else `ErrConfig` (`checkFinishedStart`, #137); S4's rule (`TurnLease`), `leaseRun` of the turn run's lease, and for a lease another holder has, the read of `run:complete`, else `ErrTurnContended` (`"contended"`); then `Agent.runLoop` of the turn's run under the lease: `Journal.open`, `completedAnswer` and `checkFinishedStart`, `holdToStart`'s input check, the approval and interrupt pauses, the budget check and `@llm/<n>` (`recorded`), `run:complete`, and the lease's release when it returns; P14's `run:cancelled` reads |
| `ADo` | S `appendTurn`: `store.Do` of `turn/<n>`, the claim and same-run checks, the skip of a slot another handle took; S2's fix checks the turns the handle has loaded first |
| `AReload` | S `runTurn`'s `reload` after the append |
| `TurnId`, `EventId` | K `sessionTurnRunID`, `sessionEventRunID`, and `checkRunID`'s refusal of `>` in a root run ID |
| `Idle`, `Fail` | the caller: a delivery, and its redelivery after an error, a pause or a crash |
| `SWGet`, `SWPut` | historical only (`Bug = "StepWrapped"`): the messaging guide's `Step` around `Send`, before #20 |
| `Crash`, `Cancel` | a process dies (no code); `Cancel` (`agent/cancel.go`, D1) of a turn's run: `run:cancelled`, or on a saga turn (`SagaTurns`) the rollback request |

### Properties

Derived from the `Session`, `Send`, `SendOnce`, `appendTurn` and `WithTokenBudget` godoc, the
messaging guide and `docs/GUARANTEE.md`:

| Property | Kind | Statement |
|---|---|---|
| `TurnOnce` | invariant | each turn at most once: no run's turn is recorded in two slots ("no turn is recorded twice") |
| `KeyOnce` | invariant | `SendOnce` at most once: one key is at most one turn record, and at most one run did a key's work |
| `MsgOnce` | invariant | one message, one turn record (holds for `SendOnce`; a limit for `Send`, which has no key) |
| `NoCrossTalk` | invariant | every reply, and every turn record, answers its own message in its own session ("never answer one message with another's reply") |
| `NoLostTurn` | invariant | a caller answered by a turn finds that turn in the history ("never lose a turn") |
| `SeedFaithful` | invariant | every model call of a turn sees one transcript, the one its `from/` record names |
| `CausalOrder` | invariant | a turn never saw a turn recorded after it |
| `AppendOnly` | action | `start/<n>` and `turn/<n>` are never changed or moved: every reader reads one history in one order |
| `BudgetHeld` | invariant | a turn's run never makes more model calls than its budget (one unit per call) |
| `SpendOnce` | invariant | the journal counts no billed call twice |
| `NoFalseRefusal` | invariant | `Send` refuses a message ("a turn for ... is still open") only while the journal holds an open turn of another message that can still finish |
| `Answered` | liveness | every caller is answered or stops for a final reason, crashes included |
| `TurnsSettle` | liveness | every Send turn started is eventually recorded: a session whose driver died resumes |
| `EffectNotReachable` | vacuity | must be violated: some session caller is answered |

Fairness: every caller step is weakly fair; crashes, error replies, pauses and `Cancel` have
finite budgets and no fairness.

### Configurations

States are distinct states; times are TLC's own on the development machine (Apple M1 Pro, one
worker per configuration, four at a time, as the CI job runs them), under load. Each passing
configuration is also run for vacuity. The `ci` configurations run the fixes of S1 and S2 (and
S3's and S4's rules where they say so); the regressions and findings below run the rules before
their fixes.
The whole pull-request set (10 `ci` configurations with their vacuity runs, and 13 regression,
finding and limit configurations) took 46 seconds on the CI runner alone (four at a time); in the merge queue's run of every model it
adds about 170 seconds of TLC and JVM time to the four slots, about 43 seconds of wall time.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `workers-send` | ci | One `Send` message delivered to two workers, each with a handle in its own process; a crash. | 8,596 | 3 s |
| `shared-send` | ci | One handle shared by two callers sending one message (a redelivery, or a retry while the first still runs); an error reply and a pause. | 8,722 | 4 s |
| `workers-once` | ci | `SendOnce` of one key delivered to two workers; an error reply and a crash. | 9,535 | 7 s |
| `seed-once` | ci | Two `SendOnce` messages on two workers, turns of two model calls, a crash: a turn cut off between its calls resumes with the transcript its `from/` record names. | 1,906 | 4 s |
| `ids` | ci | Run IDs since #86: session `"chat"`'s first `Send` beside a root `Run("chat/t0")`; a crash. | 510 | 3 s |
| `ids-sessions` | ci | Run IDs since #86: session `"chat/e"`'s first `Send` beside session `"chat"`'s `SendOnce` of key `"t0"`; a crash. | 1,343 | 3 s |
| `budget` | ci | S4's rule (a drive holds the turn run's lease): one message on two workers, turns of three model calls, a budget of three, a crash. | 16,498 | 3 s |
| `cancel-close` | ci | S3's rule: P14's `Cancel` of a Send turn's run, which is then recorded closed, and a second message. | 869 | 3 s |
| `cancel-saga` | ci | The same for saga turns (`SagaTurns`), whose `Cancel` writes only a rollback request: the next message's `Send` drives the turn's rollback under the turn lease and records the turn closed (`CancelRule = "rollback"`, #138 review finding 6). | 1,081 | <1 s |
| `cancel-saga-shared` | ci | The same with three messages on one handle: the rollback (`SRb`) runs without the handle's mutex, so another caller on the handle may close the turn and start its own meanwhile (#138, second review). | 24,056 | 1 s |
| `live-resume` | ci | `Answered` and `TurnsSettle`: two workers with one message each, a crash; every caller sends again until answered. | 4,490 | 13 s |
| `key-reuse` | ci | One `SendOnce` key reused for two messages on two workers, with the turn lease; an error reply and a crash: a finished run answers only the input it recorded (#137, R137-2). | 6,119 | 1 s |
| `deep-workers-send` | nightly | One `Send` message on two workers; an error reply and a crash. | 106,192 | 9 s* |
| `deep-three` | nightly | One `Send` message on two workers and a second message on the first; an error reply and a crash. | 8,934,366 | 4 min 20 s* |
| `deep-shared` | nightly | One handle shared by three callers: one `Send` message sent twice and a `SendOnce`; an error reply and a pause. | 337,360 | 8 s* |
| `deep-once` | nightly | `SendOnce`: one key on two workers and a second key; two error replies and a crash. | 2,285,252 | 4 min 17 s* |
| `deep-cancel` | nightly | S3's rule with three callers and a crash. | 8,909,504 | 3 min 51 s* |
| `deep-cancel-saga-shared` | nightly | `cancel-saga-shared` with a crash. | 843,486 | 14 s* |
| `deep-live` | nightly | `Answered` and `TurnsSettle` on two workers: an error reply, a crash and a pause. | 92,437 | 17 s* |

\* Nightly times are TLC's own with eight workers on the development machine while it ran other
jobs; on the CI runner (four workers) expect about twice as long, about 25 minutes for the set.

### Regressions, findings and limits

Each regression restores a historical rule behind `Bug` and must fail with its property, and
passes with `Bug = "none"`. S1's, S2's and S4's regressions, and the finding S3, run the rule
before the fix (`Fix`, `CancelRule`, `TurnLease`) and must fail; the `ci` configurations check
the fixed rules.

| Config | Group | The rule or behavior | Expected | Trace |
|---|---|---|---|---|
| `regress/root-shares-turn` | regress | #86: session runs were `"<id>/t<n>"` and `"<id>/e/<key>"`, so `Run("chat/t0")` and session `"chat"`'s first `Send` shared a journal, and whichever finished first handed the other its answer (`Bug = "SlashIds"`). | `NoCrossTalk` | 12 states |
| `regress/session-shares-turn` | regress | #56: session `"chat/e"`'s first `Send` and session `"chat"`'s `SendOnce` of key `"t0"` both ran `"chat/e/t0"`; the second got the first's reply without a model call (`"SlashIds"`). | `NoCrossTalk` | 16 states |
| `regress/index-turns` | regress | #22: a Send turn ran under the next turn index with no start record; `"x"` finished its run, the process died before the turn was recorded, and the next message resumed that run and got the reply to `"x"` (`"IndexTurns"`). | `NoCrossTalk` | 13 states |
| `regress/no-skip` | regress | #22: two handles recording at one index kept only the first, and the other turn vanished (`"NoSkip"`). | `NoLostTurn` | 20 states |
| `regress/step-wrapped` | regress | #20: the messaging guide wrapped `Send` in a `Step` keyed by the event id; the process died after the session recorded the turn and before the `Step` recorded the reply, and the redelivered event opened a second turn (`"StepWrapped"`). | `KeyOnce` | 23 states |
| `regress/no-from` | regress | #56: a turn cut off between its model calls resumed seeded with the transcript as it then stood, which a turn answered in between had changed (`"NoFrom"`). | `SeedFaithful` | 23 states |
| `regress/s1-stale-open` | regress | S1 (below, fixed in #137): a stale handle refuses the next message for a turn another worker finished. | `NoFalseRefusal` | 17 states |
| `regress/s2-shared-send` | regress | S2 (fixed in #137): two callers on one handle send one message, and its turn is recorded twice. | `TurnOnce` | 18 states |
| `regress/s2-shared-once` | regress | S2 (fixed in #137) through `SendOnce`: one key delivered twice to one handle has two records. | `KeyOnce` | 17 states |
| `regress/s3-cancel-wedge` | regress | S3: `Cancel` of an open Send turn's run, and every other message is refused for ever (`CancelRule = "none"`). | `NoFalseRefusal` | 12 states |
| `regress/s3-saga-wedge` | regress | #138 review, finding 6: S3's rule as P14 first built it (`CancelRule = "close"`) acts only on `run:cancelled`, so a saga turn's `Cancel` (a rollback request) leaves the turn open and every other message refused. | `NoFalseRefusal` | 15 states |
| `regress/s4-budget-two-workers` | regress | S4 (fixed in #137): two workers drive one turn's run with no lease, and the turn spends past its budget (`TurnLease = FALSE`). | `BudgetHeld` | 18 states |
| `regress/done-any-input` | regress | #137 review, R137-2: a finished run returned its answer whatever input it was given, so a `SendOnce` key reused for another message, its run finished and not yet recorded, answered with the first message's reply (`"DoneAnyInput"`). | `NoCrossTalk` | 15 states |
| `limits/send-redelivered` | limit | `Send` has no key: the process dies after the turn is recorded and before the reply, and the redelivered message opens a second turn. | `MsgOnce` | 24 states |

### Findings

Found by this model on `main` at `91909b7` (#130 merged). S1, S2 and S4 are fixed in #137,
whose Go tests (`agent/session_test.go`) failed first; their configurations are
regressions now (`regress/`). S3 is against P14's design, which was not built then, as L2 and L3
were; the maintainers adopted its rule (rule 16 of the P14 contract in `docs/design/api-v1.md`).
It landed with P14 (`Session.startTurn`'s `closeIfCancelled`; the test is
`TestP14Rule16_CancelledTurnIsClosed`, committed failing first), and it is a regression: it keeps
failing under `CancelRule = "none"`.

- **S1: a stale handle refuses the next message for an open turn that another handle finished**
  (`regress/s1-stale-open`, `NoFalseRefusal`, 17 states).
  - `startTurn` returns `ErrConfig` ("a turn for x is still open; send that message again")
    from the handle's own `s.open`, without reading the journal. A handle whose `Send("x")`
    started the turn and then failed or paused keeps `x` open in its view. Another worker,
    given `x` again, finishes and records the turn. The first handle then refuses `"y"` on
    every try: nothing on that path reloads it. The model's trace is fault-free: a caller
    still driving `x` on one handle, `x` finished through another worker, and `"y"` sent on
    the first handle.
  - The test is `TestModel12_S1_StaleOpenTurnRefusesNextMessage`: a model that fails its
    first call, `h1.Send("x")` fails, `h2.Send("x")` answers, and `h1.Send("y")` is
    `ErrConfig` three times out of three.
  - Fix (`Fix = {"S1"}`, #137): when the open turn is another message's, reload once and
    check again before refusing. The godoc already says "a handle that finds the journal moved
    on reloads it".
- **S2: one handle records a turn twice** (`regress/s2-shared-send`, `TurnOnce`;
  `regress/s2-shared-once`, `KeyOnce`).
  - Two callers on one handle send one message (a redelivery, or a retry while the first still
    runs): `Send` joins the open turn and `SendOnce` runs the key's turn, so both drive one run.
    The first records `turn/0` and reloads the handle. `appendTurn` then starts the second's
    append at the handle's new count, past `turn/0`, so its same-run check never sees it, and it
    records the run's turn again at `turn/1`. The history holds the message and its answer
    twice, and every later turn is seeded with both; for `SendOnce`, one key has two records.
  - The test is `TestModel12_S2_SharedHandleRecordsATurnTwice` (`Send` and `SendOnce`): the
    first caller's model call is held while the second joins, and the second's load of the
    run is held until the first returned. The transcript holds `[x re: x x re: x]`.
  - Fix (`Fix = {"S2"}`, #137): `reload` keeps the set of runs among the loaded turns, and
    `appendTurn` returns at once for a run in it.
- **S3, against P14's design: `Cancel` of an open Send turn's run blocks the session for ever**
  (`regress/s3-cancel-wedge`, `NoFalseRefusal`).
  - D1 cancels a run; a session turn is a run. A cancelled turn run never completes, so its
    `start/<n>` stays open: `Send` of its message returns `ErrRunCancelled` every time, and
    every other message is refused with `ErrConfig` naming the open turn. `SendOnce` is not
    blocked (its turns have no start record), but its key stays unanswered.
  - Proposed rule (`CancelRule = "close"`, `cancel-close`, `deep-cancel`): a turn whose run was
    cancelled is recorded closed (a `turn/<n>` record naming the run, with a cancelled
    answer), which ends the open turn. `startTurn` checks `run:cancelled` of the open turn's
    run before refusing (one `Get`), and records the close itself; the caller of the cancelled
    message gets `ErrRunCancelled`. Adopted: rule 16 of the P14 contract, built by P14. The
    `Get` is of `run:cancelled`; when it is there, the end markers that could precede it are read
    too (`cancelledFirst`), so a turn whose `run:complete` landed first is not closed (model 10's
    L3 rule, which this model abstracts).
  - A saga turn (#138 review, finding 6; `SagaTurns`, `CancelRule = "rollback"`, `cancel-saga`,
    `regress/s3-saga-wedge`): `Cancel` of a saga writes only its rollback request, so the turn's
    run has no `run:cancelled` to close it on. The session owns its turns: `closeIfCancelled`
    finds the request (one `Get`), `rollbackTurn` drives the turn's run under the turn lease
    (#137's S4 rule; a lease another holder has is `ErrTurnContended`), which rolls it back and
    writes `run:cancelled`, and the check runs again and records the turn closed. A turn whose
    answer was recorded before the request completes instead, and is not closed.
  - The rollback runs without the handle's mutex (#138, second review): compensators may take as
    long as any tool call, and the mutex is never held while a turn's run is in progress. The
    model first took the rollback, its `run:cancelled` and the closing record's mutex in one
    `SCheck` step. The code now has a window there, so the model has it too: `SCheck` releases
    the mutex and goes to `SRb`, the rollback as one step under the turn lease, which returns to
    `SCheck` with the journal read again. Every behaviour of the one-step version is one of the
    split model's (`SCheck`, `SRb`, `SCheck` with no other step between them), so the split
    model passing shows the one-step abstraction hid no violation of these properties in these
    configurations; the rollback inside the run stays one step, as models 10 and 11 check it
    (its only effect the session reads is `run:cancelled`, which a drive of the turn also writes
    without the mutex at `DLoad` and `DCall`). Another caller on the handle may check,
    close the turn and start its own turn in that window. S1 (the read before a refusal), S2 (the
    loaded-turn check in `appendTurn`, under the mutex), S4 (the rollback is a drive under the
    turn lease) and rule 16 (the closing record, under the mutex after the read) are unchanged,
    and `cancel-saga`, `cancel-saga-shared` (three messages on one handle) and
    `deep-cancel-saga-shared` (with a crash) pass every property.
  - Two more points P14 reconciles (rule 16's note): recovery skips session runs while
    `ResumeAgent` lists `session_turn` among its kinds (a recovery resumer must seed a turn from
    its `from/` record, and the session records the turn only when its message is sent again);
    and `Status` of a turn's run says `Completed` before the session records the turn.
    P14 decided both (maintainer to confirm): recovery keeps skipping session runs, and
    `ResumeAgent` drives only runs of kind `agent` (a `session_turn` start is `ErrNotResumable`),
    so this model's assumption that only the session drives a turn stays true; and `Status`
    reports the turn's run as a run (`Completed` once `run:complete` is written), its godoc and
    the session's say that the session's own record says a turn is answered.
- **S4: a turn's budget is spent once per worker** (`regress/s4-budget-two-workers`,
  `BudgetHeld`).
  - A turn's run is driven with no lease, so two workers given one message (the redelivery
    `SendOnce` exists for, or `Send` on two handles) both drive it. Each counts the journal's
    spend when it loads, then its own calls and the records of the other it takes; a call
    whose record lost goes to the meter as late spend, which no running drive counts. Neither
    drive sees the other's later calls. `WithTokenBudget`'s godoc says "a check sees every
    call that has returned" and bounds the overshoot by the calls in flight; with two drivers
    the overshoot grows with the budget: in the model the turn makes twice its budget's calls
    (2 over at a budget of 2, 4 at 4, 6 at 6).
  - The test is `TestModel12_S4_TwoWorkersOvershootATurnBudget`: two processes (two
    `Journal`s over one store) send one message, a model that lets them call in turn reports
    one token per call, and a budget of 6 tokens makes 12 model calls (6 each).
  - Fix (`TurnLease = TRUE`, `budget`, #137): the session drives a turn's run under its lease
    when the store has a `Leaser`, as `Lease` drives a run. The lease is asked for before the
    drive reads anything else of the run but `run:complete` (a finished run needs none): a
    second drive gets `ErrTurnContended` (`"contended"`), before any input check, and the
    message is sent again. One drive at a time loads the whole journal, and `BudgetHeld` holds. Counting a lost record's own spend in the drive as well would not be
    enough: the model then overshoots by half the budget.

Accepted limit: `limits/send-redelivered` (`MsgOnce`). `Send` has no key: when the process dies
after the turn is recorded and before the reply, the redelivered message opens a second turn.
`SendOnce` exists for this; `MsgOnce` holds in `workers-once` and `deep-once`.

### Keeping model 12 and the code in step

- **The map** above, with `// protocol:sessions` regions in `agent/session.go` and
  `agent/keys.go`, checked by `modelsync`. The Models job's path filter covers `agent/`.
- **Regressions** for every historical session bug the model can state: #20, #22 (two of its
  three bugs; the third, a stale handle answering with another message's reply, is the start
  claim the model always has), #56 (two of three; the data race is not a protocol rule) and
  #86, each a `Bug` value.
- **No vocabulary block**: the session's records (`start/`, `from/`, `turn/`) are named in the
  map.
- **Not built yet** (M3): trace validation. The hooks would be `startTurn`'s claim,
  `turnSeed`'s `from/`, `appendTurn`'s slots and `reload`.

## Model 13: probes for unknown outcomes

`probes/Probes.tla` checks the probe design of [docs/design/probes.md](../../docs/design/probes.md):
on resume, a tool call whose latest attempt has a marker and no result is probed ("did this
call's effect happen?") instead of halting, and the drive acts on the verdict. It is a model of
its own, in plain TLA+ rather than PlusCal, so model 1's cost and its Apalache proof are
unchanged; it restates the claim rules it needs (numbered attempts, first writer wins, an attempt
marker that records whether the call's requests carry the fence). It has no Go code yet, so no
map and no markers. Its vocabulary block names the record kinds for the vocabulary test to read
once the code lands.

### What is modelled

- **A provider.** A sent request stays in flight (`wire`) until the provider applies it (`Land`),
  whatever becomes of the driver that sent it, so a stalled or dead driver's request can land
  after a probe. Under `void`, the provider keeps a watermark: a fenced request of an attempt
  below it is rejected. Under `dedup`, it applies one fenced request per call key and answers
  later ones with the applied outcome. A request of an attempt in `UnfencedAttempts` (a tool
  version that sent no fence) is applied whatever the fence.
- **Leases are not fenced.** A drive starts under the run's lease; `Lapse` ends a lease at any
  time and its holder keeps running. `Tick` marks an attempt older than its minimum age.
- **The probe.** Any driver at the resume gate may make the pure lookup (`Probe`), which needs no
  claim: Happened if the effect landed, absent otherwise, or Unknown at any time. Unknown is
  recorded and counted; past `Cap` the gate halts until a person grants fresh probes (`Grant`).
  Acting (`ActClaim`, `Act`) needs the claim on the next attempt, the run's lease and the
  attempt's minimum age, and, with `CheckStamp`, that every attempt's marker records Fenced.
  Happened records the result under the next attempt; under `void` the act is an atomic
  check-and-void (Happened if the effect landed, else raise the watermark), then NotHappened and
  a re-run; under `dedup` it is a replay under the call key; under `lookup` it is NotHappened from
  the lookup alone (the counterexample).
- **Attempt-scoped results** (`PerAttempt`). The call's outcome is the result recorded for its
  latest attempt; with `PerAttempt = FALSE` there is one result key per call, first write wins.
  A driver whose request was rejected records a failure.
- **Crashes**: a driver forgets everything; its request stays in flight.

| Property | Kind | Statement |
|---|---|---|
| `AtMostOnce` | invariant | the effect lands at most once |
| `OutcomeTrue` | invariant | the call's outcome reads "ok" only if the effect landed, and "failed" only if it never did |
| `VerdictTrue` | invariant | a recorded Happened follows a landing; a recorded NotHappened for an attempt means no attempt up to it has landed, in every later state |
| `RerunNotReachable` | reachability | expected violated: a probe voids an attempt and the call then runs once, its outcome recorded |
| `HappenedNotReachable` | reachability | expected violated: a probe records Happened as the call's outcome |

### Configurations

Two drivers. Pull requests: attempts 0..2, one crash, `Cap = 1`, one grant. Nightly: attempts
0..3, two crashes. A third driver, at attempts 0..3, did not finish within ten minutes.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `probe-off` | ci | no probe (today): a live attempt with no result halts | 477 | 1 s |
| `probe-observe` | ci | a Happened-only probe | 11,947 | 1 s |
| `probe-void` | ci | F-void: lookup, then an atomic, monotonic check-and-void | 68,919 | 1 s |
| `probe-dedup` | ci | F-dedup: replay under the call key | 66,327 | 1 s |
| `probe-void-unstamped` | ci | F-void, attempt 0 made without the fence: its marker lacks Fenced, so the call halts | 11,947 | 1 s |
| `probe-void-reach` | ci | reachability: a void and a re-run (`RerunNotReachable` violated) | 2,378 | 1 s |
| `probe-observe-reach` | ci | reachability: a recorded Happened (`HappenedNotReachable` violated) | 1,283 | 1 s |
| `deep-probe-void` | nightly | F-void, attempts 0..3, two crashes | 1,071,150 | 11 s |
| `deep-probe-dedup` | nightly | F-dedup, attempts 0..3, two crashes | 798,856 | 8 s |

### Counterexample configurations

Each is in `probes/regress/` and must fail with its named property:

- `lease-as-fence` (`AtMostOnce`): NotHappened from a lookup, with the original driver's lease
  lapsed and the attempt past its minimum age as the only fence. The trace: a driver claims
  attempt 0 and sends; its lease lapses; a second driver probes (absent), claims attempt 1,
  records NotHappened and sends; both requests land.
- `stale-result-one-key` (`OutcomeTrue`): F-void with one result key per call. The original
  driver's request is rejected by the void, and it records a failure before the re-run records
  its success: the call reads "failed" although the effect landed once. Attempt-scoped results
  remove it.
- `not-happened-unstamped` (`AtMostOnce`): NotHappened acted on for an attempt whose marker does
  not record Fenced. The void cannot reject its request, which lands after the re-run.
- `void-not-monotone` (`VerdictTrue`): found by this model while it was written. A void that sets
  the watermark instead of only raising it: a prober stalled before its check-and-void applies it
  after a newer prober voided a later attempt, lowering the watermark and re-opening that attempt,
  whose request then lands. The design therefore requires the provider's void to be monotonic (a
  watermark that only rises, or one tombstone per attempt that is never removed).

### Not modelled yet

The expiry fence (F-expiry), the saga rollback walk with a probe (model 9's next step), and
liveness (`ExactlyOnce`: every call is eventually recorded with one landing under fair landings,
ticks and re-drives).

## Model 14: notifications

`notify/Notify.tla` checks the notify-once protocol of the design note
[docs/design/notifier.md](../../docs/design/notifier.md) ("Notify once, across crashes"): the
audited trail `notify:<run>`, in which processes record that they observed an event, claimed a
delivery round, had it acknowledged, and raised `failing`, `overdue` or `cleared`, plus the
`failing_since` and `recovered` records of `recovery_failing`. It is in plain TLA+ like model 13.
The protocol is in `agent`: the records and the fold (`notify_record.go`, `notify_fold.go`, the lost
race being `agent.ErrTrailConflict`) and the round (`notify_engine.go`, matched as of core
728a046b). The model has no map and no markers yet; its vocabulary block names the trail's leaf
kinds. The note called it model 13, a number model 13 (probes) already has.

### What is modelled

- **The trail.** An append-only sequence. Every append is one store round trip at the position
  after the trail the writer last loaded: another record there is the lost race (`ErrSeqTaken` in
  the note, `agent.ErrTrailConflict` in the code), and the
  writer reloads and folds again; otherwise the append succeeds, or errors whether or not it
  committed (`MaxAmbig`). The fold reads only what the writer loaded.
- **Deliverers.** `Slots` per process (the drive's delivery goroutine and the sweep); each runs the
  note's five steps for one event key: load and fold (stop at `acked` or `cleared`), append
  `observed`, check the event is still current (else append `cleared`), append `overdue` once past
  the deadline, append `failing` when due, stop if another holder's claim is live, else append
  `claimed`, then a round of `Reqs` requests. An acceptance is appended as `acked`, retried in place
  on an error with the round's claim kept (the core retries for an eighth of the claim, then keeps
  the acceptance in memory and records it on its next round without sending again; time being
  abstract, the model keeps retrying, with the same outcomes: recorded, or lost to a crash, and a
  claim that lapses meanwhile is the mid-round fault); a failed round ends, and the next starts at
  step 1. A deliverer starts on a key the journal shows (a `RecoverLoop` pass, `NotifyPending`, the
  drive-end handoff) or one the trail holds open, under the run's lease when `UseLease` is set.
- **Claims.** A claim names a holder token per process incarnation and deliverer (`Holder =
  "deliverer"`); a restart is a new incarnation. Its `until` passing is an environment step
  (`ClaimLapse`, in claim order per key). The core counts another holder's claim as live until
  `until` plus a skew margin (2 minutes) and starts a round only with its whole budget left, so a
  claim lapses for its peers only after its holder is done, under the assumptions the model states:
  clocks within the margin, and a store round trip short beside the claim. What remains is a
  fault with a budget (`MaxSlow`): a claim that lapses while its holder is still in its round
  (a call abandoned at its timeout that succeeds later, or skew past the margin).
  The run's lease lapses at any time and its holder keeps running.
- **The overdue notice** (`Notice`, as in the core at 728a046b). It has a key of its own
  (`overdue:<key>`). The holder of an overdue event sends it first in its round, under the
  event's claim; a deliverer that finds another holder's live claim taken before the event went
  overdue (that holder may be gone for the whole claim) sends it under a short claim of its own on
  the notice's key, unless another peer's notice claim is live. One call; an acceptance is
  recorded as the notice's `acked`; otherwise the next round sends it again while the event is
  open. With `LongClaims`, an event's claim is not assumed to lapse (a long claim TTL), while a
  notice's short claim is.
- **The all-clear** (`Clears`, as in the core at the all-clear change). An event that stops
  standing after a delivery of it was attempted is owed a resolved notification, a key of its own
  (`r_<event>`, `resolved:<key>` in the core) with the records and the rounds of any key, and no
  deadline, so it is never overdue. It is owed when the event is acked, or cleared with a claim in
  the trail (a claim is the trace of a delivery attempt: a request can land although its reply is
  lost), and the event no longer stands; an event still open with a claim is cleared by step 3 first.
  A deliverer pass may start on it then: the catch-up scan of a drive end, a recovery pass or a
  sweep, or the scan of the open trail that reaches a run that completed meanwhile (an event is
  listed there before it is observed; the trail is kept in sealed daily segments), which the model, like every start, leaves to the fair
  deliverers; the listing and the scan are checked by the Go tests. An event never claimed is
  not told of, and `run_aborted` (never non-current in the core) has none. The recovery_failing
  episodes' all-clears use the same machinery and are not modelled. The input assumption: an event
  that stops standing does not stand again, which the keys guarantee (never reused).
- **Routing and escalation** (`Levels`, `EscMode`, as in the core at the routing change). Routing
  needs no variable: an event goes to one receiver, and a gate routed to several receivers is several
  keys (`to:<receiver>:<key>`), each with the records, claims and rounds of any key, so each receiver
  has its own acknowledgement; two `Events` are two receivers of one gate, and `Bug = "SharedAck"` is
  the one-key fan-out in which the first acknowledgement closes the other. Escalation gives each event
  `e` the keys `x1_e`, `x2_e` (up to `Levels`), the steps of a bounded chain. A step is observed, by the
  ordinary step 2, only if the prefix the deliverer loaded shows `e` not cleared and (`EscMode =
  "unacked"`) neither `e` nor an earlier step acknowledged, and `e`'s deadline (step 1) or the previous
  step's own deadline has passed with that step observed; the append at the loaded position makes the
  check atomic with the observation. `EscMode = "undecided"` is an approval: acknowledgement does not
  satisfy it, only `e` ceasing to stand. A step stands while `e` does (`Current`), has no `overdue`
  record (its deadline is the next step's) and, with `Clears`, an all-clear like any key. The chain's end
  is structural: the keys are the finite set. The watch job and the worker's dedupe are not modelled
  (the model's fair deliverers start on whatever the trail makes startable).
- **The sink.** A request is accepted, accepted with its reply lost (`MaxLost`), or fails
  (`MaxFail`; `NoBudget`: the sink never accepts).
- **Time.** Abstract: a claim lapsing, a deadline passing and `D` passing since `failing_since`
  are steps of the environment, weakly fair, in any order with everything else.
- **The lifecycle is an input.** `cur[e]` is whether event `e` still stands in the run's journal.
  Standalone, every event stands at the start and may end at any time (`ResolveEvent`); no
  protocol step writes it. `NotifyLifecycle.tla` reads it from model 10's own state instead.
- **recovery_failing.** Each process's recovery pass, while the run's recovery fails, appends
  `failing_since` when no episode is open, and observes the episode's event once `D` has passed;
  a passing pass appends `recovered`. Episodes are opened and closed by the environment.
- **Crashes.** A process dies at any step and restarts with no memory (`MaxCrash`, or `NoBudget`:
  a crash loop in which each incarnation first ends a delivery round or a recovery pass).
- **Model 10, composed** (`NotifyLifecycle.tla`, configurations with `SPEC` and `LIBRARY` lines).
  Model 10's `LifecycleMC`, unchanged, runs beside the notifier; the notifier's `cur` reads
  model 10's state (a run halted on a live attempt with no drive, a run waiting for an approval,
  a run aborted). Every step is a lifecycle step that leaves the notify variables alone, or a
  notify step that leaves the lifecycle's alone.

Abstracted away: record fields other than the kind, the key and a claim's holder (times are the
abstract steps above), backoff and the trail's pacing (a failed round's next round is the next step at step 1; pacing
and the engine's concurrent rounds, per-key lock and stuck-call rule only delay or remove calls),
the
signature and transport, the `notification_overdue` event's own delivery (the same protocol for
another key) and the digest (the same records and fold).

### Properties

| # | Property | Kind | Statement |
|---|---|---|---|
| 1 | `NoSilentDrop` | liveness | an event that stays current is acked (a sink that accepts in the end) |
| 1 | `FailingRaised` | liveness | with a sink that never accepts, `failing` is raised |
| 1 | `AckTrue` | invariant | an event is acked only after the sink accepted a request for it (with a sink that never accepts, it stays open) |
| 1 | `FailingBy` | invariant | no round is claimed once `FailAfter` requests of the key have failed, over all processes and restarts, unless `failing` is in the trail |
| 2 | `DupBound` | invariant | a key's accepted requests are at most 1 + crashes + lost replies + claims that lapsed mid-round (so 1 with none) |
| 3 | `NoConcurrentDouble` | invariant | no two deliverers are in a round of one key both under a live claim |
| 3 | `ClaimWon` | invariant | the claim a deliverer works under is its own record at the position it appended (of two appends at one position, one wins) |
| 4 | `OverdueBounded` | invariant | at most one round of a key is claimed past its deadline before `overdue` is in the trail (the one whose check raced the deadline) |
| 4 | `OverdueRaised` | liveness | an open event past its deadline gets `overdue` |
| 4 | `NoticeSent` | liveness | an open, overdue event's notice is acknowledged (claims lapse in time) |
| 4 | `PeerCovers` | liveness | with long claims: whenever the event's last claim predates its overdue record (its holder may be dead for the whole claim), the notice is acknowledged or a later claim takes it over |
| 2 | `NoticeDupBound` | invariant | notices accepted are at most 2 + crashes + lost replies + mid-call lapses (a slow holder and a peer may each send one) |
| 5 | `CrashLoopAlerts` | liveness | while recovery keeps failing, the open episode's `recovery_failing` is observed, however many restarts lose their memory |
| 5 | `EpisodeCloses` | liveness | a successful pass closes the episode |
| 6 | `LifeStepsOnly` | action | in the composition, on model 10's variables every step is a model 10 step or no change; model 10's invariants hold with the notifier interleaved |
| 7 | `Terminal`, `Once` | invariant | once a key is acked or cleared nothing more is appended for it; `observed`, `overdue`, `failing`, `acked` and `cleared` are each appended at most once per key |
| | `ObservedFirst` | invariant | every record of a key follows its `observed` (the verifier's rule) |
| | `StaleStops` | liveness | an observed event that is resolved ends cleared or acked |
| 8 | `ClearNeverEarly`, `ClearOnlyIfTold`, `ClearAfterClose` | invariant | with `Clears`: no all-clear is observed or delivered for an event that still stands, none for an event nobody was told of (no claim), none before the event is acked or cleared |
| 8 | `ClearNeverOverdue` | invariant | an all-clear has no `overdue` record and no overdue notice |
| 8 | `ClearsDelivered` | liveness | every event that stopped standing after a delivery of it was attempted gets its all-clear acked (a sink that accepts in the end) |
| 8 | `ClearAfterEventAck` | limit | does not hold: an event cleared with its request failed is never acked, and its all-clear is delivered all the same (`limits/clear-before-event`) |
| 9 | `EscOnlyIfDue` | invariant | a step is observed only after its deadline (the event's, or the previous step's) has passed |
| 9 | `EscChain` | invariant | step 2 is observed after step 1, in the trail's order |
| 9 | `EscNotWhenSatisfied` | invariant | no step is observed after the event, or an earlier step, was acknowledged (an approval: never, by acknowledgement), or after the event was cleared, on the very prefix the append is made at |
| 9 | `EscRaised` | liveness | a due step for an event that is not satisfied is observed, unless the event stops standing, is satisfied or cleared first |
| 9 | `EscDelivered`, `EscStops` | liveness | a step observed is acked or cleared (a sink that accepts in the end); a step for an event that no longer stands is closed |
| 9 | `NoSilentDrop` over two keys | liveness | with two receivers of one gate, each key is acked: one receiver's acknowledgement does not stand for the other (`route-two`; `regress/shared-ack` breaks it) |
| | `BoundNotHit` | invariant | the configuration's round bound never stops a delivery |

Property 6 needs no more than `LifeStepsOnly`: model 10's actions read no notify variable, so
none of them is enabled or disabled by the notifier, and with `LifeStepsOnly` the composition's
behaviors, seen on model 10's variables, are exactly model 10's (its reachable states included).
TLC checks `LifeStepsOnly` and model 10's invariants on every reachable state of the composition.
Fairness for the liveness properties: every deliverer step, every recovery pass and time are
weakly fair; crashes, sink faults, an event's resolution and the episodes are not.

### Configurations

States are distinct states; times are TLC's own, on a development machine (Apple Silicon, shared
with other work), one TLC worker each unless the row says otherwise, several configurations at a
time; CI runs four at a time. Pull requests: two processes, one event, up to three faults of the
kinds named. Nightly: every fault at once, three processes, two crashes, two recovery episodes, and
model 10's `life-leased` (two event keys on one trail) and a one-run approval scenario composed with
the notifier.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `notify-two` | ci | Two processes deliver one event; a crash, a lost sink reply and a claim that lapses mid-round; the event may be resolved at any time. | 261,261 | 41 s |
| `notify-ambig` | ci | Two processes; a trail append that errors (committed or not) and a failed request. | 33,518 | 7 s |
| `notify-slots` | ci | Two deliverers in one process (the drive's goroutine and the sweep), each claim naming its deliverer; a crash and a lost reply. | 133,724 | 22 s |
| `notify-leased` | ci | Two processes that deliver only under the run's lease, which lapses at any time, mid-send included; a lost reply and a claim that lapses mid-round. | 32,767 | 7 s |
| `notify-recovery` | ci | recovery_failing: two processes, a failure episode; a crash and a lost reply. | 330,375 | 1 min |
| `live-notify` | ci | Liveness (no silent drop, overdue raised, a resolved event stops): two processes, every step and time weakly fair; a crash and a failed request. | 167,551 | 3 min |
| `live-slow` | ci | Liveness with a claim that lapses mid-round. | 10,561 | 17 s |
| `live-sink-down` | ci | A sink that never accepts: failing and overdue are raised and the event stays open (AckTrue, no acked). Failures counted from the trail. | 137,001 | 3 min |
| `live-sink-down-loop` | ci | N1's fix: failures counted from the trail's claimed rounds. A sink that is down and a crash loop in which each incarnation ends one round before it dies: failing is still raised. | 5,447 | 6 s |
| `live-crash-loop` | ci | A crash loop: recovery of the run fails, and the process crashes without bound, each restart losing its memory. recovery_failing is observed, and a successful pass closes the episode. | 2,649 | 5 s |
| `notify-notice` | ci | The overdue notice: two processes, the holder sending it inside its round and a peer under a claim on the notice's key; a crash and a lost reply. | 652,169 | 53 s |
| `live-notice` | ci | The overdue notice, under fairness: an open, overdue event's notice is acknowledged; a failed request. | 24,585 | 6 s |
| `live-notice-long` | ci | The overdue notice with long claims: a holder that claimed before the deadline and died does not hold the notice back, a peer sends it; a crash. | 271,025 | 1 min |
| `compose-resolve` | ci | Property 6: model 10's life-resolve (a leased primary, one Recover pass, the operator resolving halts; an error reply and a crash) with a notifier on the run's halt. | 254,606 | 2 min |
| `compose-notify-reach` | ci | Vacuity of the notifier in the composition: a notification is delivered (NotifyNotReachable must be violated). | 2,165 | 4 s |
| `notify-clear` | ci | The all-clear: two processes deliver one event and its all-clear (key `r_e1`); the event may stop standing at any time; a crash. No all-clear for an event that stands, none for one nobody was told of, none before the event is closed, none overdue. | 496,868 | 9 s |
| `notify-clear-lost` | ci | The all-clear with a lost sink reply and a claim that lapses mid-round. | 738,858 | 14 s |
| `live-clear` | ci | Liveness of the all-clear (`ClearsDelivered`, `NoSilentDrop`, `StaleStops`): every step and time weakly fair; a failed request. | 456,617 | 3 min |
| `deep-live-clear-crash` | nightly | Liveness of the all-clear with a crash. | 993,707 | 5 min |
| `deep-notice` | nightly | The overdue notice with a crash, a lost reply and a claim that lapses mid-round. | 2,365,395 | 27 s (8 workers) |
| `deep-live-notice` | nightly | The overdue notice, under fairness, with a crash and a failed request. | 1,231,263 | 6 min |
| `deep-faults` | nightly | Every fault at once: a crash, a lost reply, a trail append error, a failed request and a claim that lapses mid-round; two processes. | 7,565,060 | 21 min |
| `deep-ambig` | nightly | A crash, a trail append error and a failed request. | 571,621 | 1 min |
| `deep-leased` | nightly | Under the run's lease: a crash, a lost reply and a claim that lapses mid-round. | 586,944 | 1 min |
| `deep-crashes` | nightly | Two crashes, a lost reply, a failed request; three requests per round. | 1,416,514 | 4 min |
| `deep-three` | nightly | Three processes, a crash and a lost reply. | 2,241,818 | 10 min |
| `deep-recovery` | nightly | recovery_failing in two episodes, one process; a crash. | 245,778 | 5 s (8 workers) |
| `deep-live-lost` | nightly | Liveness with a lost reply and a trail append that errors. | 77,709 | 1 min |
| `deep-compose-leased` | nightly | Property 6: model 10's life-leased (a saga of two calls, a leased primary and a RecoverLoop worker; an error reply and a crash) with a notifier on the run's halt and its abort. | 935,832 | 13 min |
| `deep-compose-approval` | nightly | Property 6: a model 10 run waiting for an approval, a RecoverLoop worker, the operator approving and resolving, a crash; a notifier on the approval. | 268,245 | 13 s (4 workers) |

The `ci` configurations of model 14 are in two directories so that two CI shards run them:
`notify/` (the fast ones) and `notify/ci-live/` (`live-notify`, `live-sink-down`, `live-notice-long`,
`live-clear`, `compose-resolve`: minutes each), and its regressions and limits are a third shard.
`live-clear-crash` (about 5 minutes) is nightly as `deep-live-clear-crash`; `live-clear` and
`live-clear-crash` differ only in a crash, and `live-esc-clears` and `notify-clear` still check the
all-clear with the event and with a crash in CI.

Routing and escalation configurations (states and times from local `check.sh` runs on a shared
development machine; the `ci` ones were sized to finish in minutes; `esc-unacked`, `esc-lost`, `esc-crash` and `esc-undecided` (1M to 7M states, 27 s to 3 min on a fast 10-core machine with several workers, too slow for one CI worker) are `nightly` as `deep-*`, and the safety properties of the chain (`EscOnlyIfDue`, `EscChain`, `EscNotWhenSatisfied`) are checked in CI only through the regressions that break each and the small liveness configs):

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `deep-esc-unacked` | nightly | Escalation, two steps; two processes, a sink that fails once, the event may be resolved at any time. | 1,127,613 | 27 s |
| `deep-esc-lost` | nightly | One step with a lost sink reply. | 1,195,857 | 58 s |
| `deep-esc-crash` | nightly | One step with a crash; the event is never resolved (a two-step chain with a crash is `deep-esc-crash2`). | 1,002,682 | 3 min |
| `deep-esc-undecided` | nightly | An approval (`EscMode = "undecided"`): escalated although acknowledged, two steps. | 881,759 | 2 min |
| `esc-clears` | ci | One process, a sink that fails once. Too small to deliver a step (see below): the all-clear properties for the event itself. | 1,446 | 1 s |
| `live-esc` | ci | Liveness of the chain (`EscRaised`, `EscDelivered`, `EscStops`), two processes, event not resolved. | 207,774 | 1 min |
| `live-esc-undecided` | ci | The same for an approval, one process. | 318 | 1 s |
| `live-esc-clears` | ci | `ClearsDelivered`, `EscStops`, one process. | 1,446 | 1 s |
| `route-two` | ci | Two keys for one gate (two receivers), one failing request: both are acknowledged. One process. | 3,811 | 1 s |
| `deep-esc` | nightly | Every fault but a crash with two steps: a lost sink reply, a sink that fails once, a claim that lapses mid-round; two processes, the event may be resolved at any time. `MaxRounds` is 1 + the faults' budgets (4). With the crash too (5 rounds) it did not finish in the nightly job's 350 minutes; crashes are covered by `deep-esc-crash` (one step) and `deep-esc-crash2` (two steps). | not run locally | 33 min on CI |
| `deep-esc-crash2` | nightly | A crash across a two-step chain, the event may be resolved at any time (`MaxRounds` 2): the crash with `EscChain` over a level boundary, which `deep-esc-crash` (one step, no resolve) and `deep-esc` (no crash) do not combine. | not run locally | 2 h 53 min on CI |
| `deep-esc-clears` | nightly | Two processes, a sink that fails once, with the all-clear: the step properties non-vacuously, both vacuity effects checked. | not run to completion locally (over 15 min) | |
| `deep-live-esc`, `deep-live-esc-undecided`, `deep-route-two` | nightly | The larger versions of the `ci` ones above (two processes, with the all-clear, or with the event resolved): `deep-route-two` 3,824,395 states, 23 min; `deep-live-esc` 1.1 million, 23 min; `deep-live-esc-undecided` 0.88 million, 32 min. | | |

No configuration combines a crash with a lost reply, a sink failure or a lapsed claim on a two-step chain: `deep-esc` has those faults without a crash and `deep-esc-crash2` has the crash alone, so "every fault at once" is not covered for escalation.

The vacuity check (`EffectNotReachable`, which TLC must report violated) is: with `Clears` and
`Levels`, an escalation step is delivered and so is that step's all-clear (a state with both for one
step; the event's own all-clear is not enough, since it would let the step properties hold
vacuously); with `Clears` alone, an all-clear; with `Levels` alone, the first step of a chain; else a
delivery. `EscDelivNotReachable` and `EscClearNotReachable` are its two halves, and a configuration
may name further ones to check with `\* VACUITY-ALSO: <Name>` (`check.sh` runs each as an invariant that
TLC must report violated); `deep-esc-clears` names both.

Reaching a step's all-clear takes two processes (one retrying the event, one escalating it) and a
failed request, which the one-process `esc-clears` and `live-esc-clears` (CI-sized, a second each) do
not have; their step properties therefore hold only vacuously for steps. They say so with `VACUITY:
skip`, and `regress/esc-clears-reach-step` and `-reach-clear` (a few seconds) check, at the
two-process bound, that a step and a step's all-clear are delivered. The properties over steps with
`Clears` are checked non-vacuously only by the nightly `deep-esc-clears`, which is large (it did not
finish in 15 minutes locally; not run to completion). The vacuity condition was first written as
"the last step" and then "the first step"; the former failed for a two-step chain whose sink accepts
at its first request (the last step is reached only if the first step's receiver also fails), the
latter was too weak under `Clears` (found in review): it let the event's own all-clear satisfy it.

Routing of an approval by its approvers is checked by `RouteReaches` and `RouteNoExtra` (in
`route-two`, over every map of three approvers to two receivers or no route and every route of the
kind): every approver is reached, through its route or through the route of the kind, which is
delivered to when any approver has no route and not otherwise. `regress/drop-unrouted` (`Bug =
"DropUnrouted"`) leaves the route of the kind out, as the core did before the fix, and fails
`RouteReaches`.

### Regressions: the protocol with one rule broken

Each restores a broken rule behind `Bug` (or a constant) and must fail with its property. Together
they are the mutation check of every property above.

| Config | Broken rule | Fails | Trace |
|---|---|---|---|
| `ack-first`, `ack-first-live` | `acked` appended before the request is sent ("done before the ack") | `AckTrue` (7 states); `NoSilentDrop` (25) |
| `no-until`, `no-until-dup` | a claim with no `until` holds no one off | `NoConcurrentDouble` (11); `DupBound` with no fault (13) |
| `no-lapse` | a claim that never lapses: a crashed holder's claim holds the event for ever | `NoSilentDrop` (19) |
| `no-seq` | a store that keeps the last leaf at a position instead of refusing it (no `ErrSeqTaken`) | `ClaimWon` (9) |
| `no-overdue`, `no-overdue-live` | no overdue rule | `OverdueBounded` (13); `OverdueRaised` (28) |
| `mem-failing-since` | `failing_since` kept in each process's memory: a crash loop restarts the clock | `CrashLoopAlerts` (7) |
| `no-stale-check` | no currency check (step 3): a resolved event is retried for ever while the sink is down | `StaleStops` (32) |
| `no-done-check` | step 1 does not stop at `acked` | `Once` (10) |
| `ack-no-retry` | an `acked` append that errors is not retried in place | `DupBound` (13) |
| `holder-process` | a claim names the process, not the deliverer | `NoConcurrentDouble` (11) |
| `failing-count-memory` | N1, adopted: failures counted in each process's memory | `FailingBy` (15) |
| `no-peer-notice` | only the holder sends the overdue notice (with long claims) | `PeerCovers` (19) |
| `no-notice-claim` | peers send the notice with no claim of their own on its key | `NoticeDupBound` (21) |
| `clear-early` | the all-clear is owed as soon as the event is acked, while it still stands | `ClearNeverEarly` (13) |
| `clear-unclaimed` | the all-clear is owed for an event cleared before any delivery was attempted | `ClearOnlyIfTold` (12) |
| `clear-overdue` | the all-clear has a deadline and goes overdue like an event | `ClearNeverOverdue` (16) |
| `no-clear` | an event that stopped standing after it was delivered never gets its all-clear | `ClearsDelivered` (19) |
| `drop-unrouted` | an approval with an unrouted approver is not delivered to the route of the kind | `RouteReaches` (depth 0) |
| `esc-clears-reach-step`, `esc-clears-reach-clear` | reachability: with `Clears`, a step and a step's all-clear are delivered (the vacuity probes, inverted) | `EscDelivNotReachable` (14 states deep), `EscClearNotReachable` (depth 23) |
| `shared-ack` | both receivers of a gate share one key: the first acknowledgement closes the second's | `NoSilentDrop` (liveness) |
| `esc-early` | a step is observed before its event's deadline | `EscOnlyIfDue` |
| `esc-skip` | step 2 does not wait for step 1 | `EscChain` |
| `esc-when-acked` | a step is observed after the event or an earlier step was acknowledged | `EscNotWhenSatisfied` |
| `no-esc` | no escalation rule, under fairness | `EscRaised` |
| `no-esc-stop` | a step stands after its event stopped standing | `EscStops` |
| `compose-in-journal` | the notifier writes the run's journal (its claim as an attempt marker on the run's last call, as a notification run as a Step of the run would) | `LifeStepsOnly` (12) |

### Limits and findings

- `limits/stale-alert` (`NoStaleDelivery`): the race the note documents. The currency check and
  the send are not atomic, so a request is accepted for an event resolved a moment before.
- `limits/clear-before-event` (`ClearAfterEventAck`): the all-clear is not promised after the
  event. An event whose request failed and that stopped standing is cleared, never acknowledged,
  and its all-clear is delivered all the same (a request that failed may have landed); the
  all-clear names the event's key, which is how a receiver matches them in either order.
- `limits/not-exactly-once` (`ExactlyOnce`): at least once, not exactly once; a lost reply alone
  makes a second delivery.
- `limits/notice-slow-holder` (`NoticeOnce`): one duplicate notice with no crash, lost reply or
  lapse, as the core says: a holder that claimed before the deadline is slow and its round fails, a
  peer sends the notice under its notice claim, and the holder's next round sends it before the
  peer's acknowledgement is in the trail (17 states). The stable ID lets the sink drop it. The Go
  code no longer does this: a holder skips the notice while a peer's notice claim is live, so the
  model's holder-sends-in-round step is looser than the code here.
- `limits/notice-late-holder-dies` (`NoticeSent`, with long claims): a holder that claimed after
  the deadline and died holds the notice back for its claim, as it holds the event itself (the
  note's accepted cost of a crashed holder).
- **N1: `failing` counted in memory** (`regress/failing-count-memory`, `FailingBy`; adopted). The
  note said "On failure, count it; after the 8th total failure append failing once". A count in
  process memory restarts at zero on every restart: with a sink that is down, one request a round
  and one crash, p1 claims round 1 and fails; dies; its restart waits out the old claim, claims
  round 2 and fails (two failures, its memory says one), then claims round 3 with no `failing`.
  A crash loop never raises it. The core counts failed rounds from the trail's `claimed` records
  (`ceil(8 / 3)` rounds claimed with no ack, crashed rounds included), which the model checks in
  every other configuration; `live-sink-down-loop` shows it raised under a crash loop.
- **N2 and N3: budgets at a long claim TTL** (core 728a046b, by arithmetic; fixed in 958cfd4c). A
  peer's notice claim lasted at most 2 minutes, but its call may take an eighth of the claim TTL and
  its acknowledgement's retries another eighth, so above an 8-minute TTL another peer could send the
  notice again (N2); the core now claims min(TTL, max(2 min, TTL/4 + 30 s)). `roundBudget` counted
  the notice's call but not its acknowledgement's retries, so a round under its holder's own live
  claim could run an eighth of the TTL past `until`, past the 2-minute skew margin above a 16-minute
  TTL, and a peer could take the event over with no fault (N3); the budget now counts both
  acknowledgements, six eighths of the claim and the backoff. Durations are abstract in the model,
  so `Notify.tla` checks this arithmetic as an `ASSUME` for every claim TTL from 30 s to 2 h: a
  round's worst case fits its budget, a fresh claim covers the budget, and a peer's notice claim
  covers the notice's call and acknowledgement. A second `ASSUME` checks that the budgets before
  958cfd4c fail, and replacing either fixed formula with its old one makes TLC report the assumption
  false. With these budgets, a mid-round lapse needs skew past the margin or a call abandoned at its
  timeout that succeeds later; the configurations without `MaxSlow` (`live-notice-long` among them,
  with `NoticeDupBound` under long claims) have none.

**Signing and anchoring the trail is outside the model, and changes none of its properties.**
`audit.AuditedEventStore` publishes a signed tree head over the trail after an append has committed.
It reads the trail, writes only to the anchor, and does not alter the result or the timing of the
append: a background publisher does the work, so a round's appends cost what they did (the claim
arithmetic of `N2`/`N3`, which counts the store's round trips as short, still holds, and `Notify.tla`'s
`ASSUME` over the claim TTLs is not touched). No delivery property reads the anchor or the head
(`NotifyOnce`, `NoticeOnce`, the liveness properties, the composition with model 10), and the head
adds no step that writes the trail. What anchoring adds are properties of the evidence, not of
delivery: heads grow, and each commits to a prefix of the trail. They are checked by Go tests
(`audit/audited_event_store_test.go`), not by this model.

Two rules the model needed, which the note implies but does not state: the claim's holder is
unique per process incarnation and per deliverer (`holder-process`), and an `acked` append that
errors is retried in place with the round's claim kept (`ack-no-retry`).

## Model 15: approver identity

`identity/Identity.tla` checks the counting, status, time and gate rules of the
[approver-identity design](../../docs/design/approver-identity.md) (certificate-bound approvers)
before the Go code that implements all of them lands. It is a model of its own, in plain TLA+ rather
than PlusCal (like model 13), so model 1's cost and its Apalache proof are unchanged. Model 1b
checks what the gate does around these rules, with crashes, redeploys and recovery, for a
certificate-bound approver (see [Model 1b](#model-1b-the-approval-gate)): the two together are the
"Formal model impact" section of the design note, and its table says where each property is checked.

### What is modelled

- **Certificates.** A CA issues certificates, each with a holder (the person whose key it
  certifies), an identifier (its SAN), a validity interval `[nb, na]` and, once revoked, an effective
  time `E` that may lie in the past (a compromise date). `IssueCert` gives a holder an identifier of
  their own (the name constraint); `MisIssue` (`CanMisIssue`) gives one an identifier of another
  person. The verifier rejects a mis-issued certificate only with `NameCons`.
- **A CRL series and the verifier's two views.** The CA publishes CRLs (number, `thisUpdate`, the
  revocations it knows, each with its `E`). The verifier keeps an **archive** (`rcvd`, every CRL it
  received), which the live count, the pre-execution check and the final tier all read: a listing in any
  received CRL revokes, and absence is read from any received CRL that is fresh enough and passes the
  `L(C)` rule (as `EvaluateStatus` does, which falls back to an earlier usable CRL). `snap` is only the
  latest received CRL, kept for a probe (`NumRule` keeps the higher number when an older one arrives
  later). `CRLPublish` delivers a CRL; `WithholdCRL` publishes one the verifier never gets;
  `RollbackCRL` delivers an older one later.
  `Prune` lets the CA drop an expired certificate's entry after one CRL beyond its `notAfter` (RFC 5280
  section 3.3).
- **A journal with signed heads.** Each decision is a journal record; `Anchor` is the application's
  write path signing a head over the journal so far, blocked once the gate waits (the application is
  waiting for the gate); `GateAnchorStep` is the gate's own `Reanchor` before it tallies a decision no head
  covers; `SkewHead` signs a head with a time that is not the real one. `A(d)` is the signed time of
  the smallest-size covering head. With `NonDec`, two heads out of order (a larger head stamped earlier,
  or two of one size with two times) are both contradictory and a decision whose `A` comes from either
  does not count.
- **Decisions.** `SubmitCert(c, a, t)`: a decision signed with the key of certificate `c`, naming
  approver `a`, claiming decision time `t` (the true time, or with `CanBackdate` an earlier one;
  `CanMisbind` lets `a` differ from the leaf's identifier). A stolen key and a genuine one are the
  same submission: no rule reads who held the key.
- **The counting rule** (`Count`): the head covers the record and is not contradictory; the leaf's
  identifier is the approver's (`IdBind`) and, with `NameCons`, its holder's own; `nb <= A(d)`;
  `nb <= decided_at <= na` and `decided_at <= A(d) + Skew`; `A(d) <= na + Grace`; and some
  received CRL is usable (no older than `MaxAge` with `Fresh`, issued at or after `A(d)` unless `CountLive`; and,
  with `LBoundCount`, a CRL beyond the leaf's `na` only if it is `L(C)`: the first archived CRL beyond
  `na`, with a predecessor in the archive that it follows, the next number with `Cov = "number"`,
  within `Period` with `"time"`, and nothing with `"none"`, because the CA may have dropped the entry
  from any later CRL, RFC 5280 section 3.3) and does
  not list the leaf with `E <= A(d)` (with `RevByClaim`, the historical error, `E` is compared with the
  signed `decided_at`). A seat is an identifier (`DedupSeat`); the gate tallies at `K` seats, and only
  when no counted decision is listed in the archive (`TallyRecheck`); the terminal tally is not
  recounted (`StickyTally`); a revocation with `E <= A(d)` in the archive removes a decision for good
  (`DropRevoked`; with `DeadGuard` the decision is not counted again, which matters when a head
  stamped earlier moves `A(d)` before the revocation); stale status never does (`StaleSticky`, else `DropStale`).
  `DropRevoked` is not needed for safety beyond the tally recheck (`Tally` refuses while a counted
  decision is listed, and `Exec` re-checks the archive); it is what lets a tally form past a revoked
  decision, which `id-revocation-reach` shows is reachable.
- **Execution** (`Exec`): with `ExecRecheck`, the call runs only on a status no older than `ExecAge`
  that satisfies the same `L(C)` rule (`LBoundExec`) and with no counted decision's leaf listed with
  `E <= A(d)` in the archive.
- **A CA tier** (`CATier`): the leaf's issuing CA is certified by a root, which publishes its own, slower
  CRL series (`RootCRL`, `WithholdRootCRL`, at least `RootSpacing` apart) and may revoke the CA with an
  effective time (`RevokeCA`). A revoked CA revokes the chain below it. Each tier has its own status age,
  as the two-tier design (user, 2026-10-16) has it: the leaf's CRL at `MaxAge` for the count and `ExecAge`
  for the call, the root's at `MaxAgeCA` and `ExecAgeCA` (`ExecStatusAgeFor` of the CA, longer because the
  root publishes rarely). The count needs a fresh root CRL that does not list the CA with `E <= A(d)`
  (`CountCATier`), the tally rechecks the root archive, and the call runs only on a root CRL no older
  than `ExecAgeCA` (`ExecCATier`). The ghosts are `eb` (the leaf tier) and `ebC` (the CA tier);
  `NoExecAfterKnownRevocation` is both, `NoExecAfterLeafTierRevocation` and
  `NoExecAfterCATierRevocation` one each; `TallyClean` covers the root archive too. One CA tier only: no CA validity interval, no pruning by the
  root (so a withheld, older root CRL never hides a listing a later one lacks), no root `L(C)`.
- **A gate crash** (`Crash`, `CanCrash`): the gate restarts, losing the counted set and the wait; the
  journal (the heads and the terminal tally) and the archive are not lost. The decisions are counted
  again, and the pre-execution check runs on the journaled tally.
- **The final tier** (`FinalWit`): with a CA tier (`CATier`, `FinalCATier`) a decision is final only with a received root CRL at
  least `W` after `A(d)` and no received root CRL listing the CA with `E <= A(d)` (the root never prunes, so
  a witness needs no coverage of the root's series between); `FinalNeedsCompleteSeries` covers the root
  (`id-final-ca`, `regress/final-no-ca-tier`). On the leaf side a decision is final with a witness CRL `S` issued at least `W`
  after `A(d)` when no CRL of the archive lists a leaf with `E <= A(d)`, `S` beyond `na` is the first
  archived CRL after `na` (`L(C)`), and the series is covered from `A(d)` to `S` by `Cov`: `"number"`
  (consecutive numbers), `"time"` (each CRL within the declared `Period` of its predecessor and the one
  in force at `A(d)` reaching it) or `"none"`.

### Model-code map

Each label is one atomic step (or, for `FinalWit`, one predicate). The Go regions are on main; the
actions whose Go is in the certificate-bound approver's pull request (`CertApprover`,
`CertDecisionVerifier`) or is the environment (the CA, the clock, the adversary) are in the no-code
list and are marked when that code lands. The Go refinement test that runs the model's scenarios
through `TallyApprovals` comes with that code.

<!-- modelsync: no-code identity IssueCert MisIssue Revoke CRLPublish WithholdCRL RollbackCRL ClockTick SkewHead SubmitCert GateOpen DropRevoked DropStale Exec Crash RevokeCA RootCRL WithholdRootCRL -->
<!-- modelsync: map identity -->
| Label | Go |
|---|---|
| `Count` | `audit.CertIdentity.VerifyChain` (chain, identifier, window, `anchorGrace`: rules 1 to 3) and `EvaluateStatus` with `evalCert` (rule 5: the status rule, usable only for `[A(d), L(C)]`, no `E <= A(d)`); `CertApprover.VerifyCertDecision` (with `provableAt`, the covering head and the non-decreasing head-time rule: `A(d)`) joins them for the certificate-bound approver, and `agent.TallyApprovals` calls it; `audit.TestModel15Refinement` runs each counterexample configuration's scenario through them and compares the counted set. Go's count is stateless (every evaluation recounts every decision against the current journal, heads and status), so the model's tally recheck and dead set map to that recount, not to separate Go state |
| `FinalWit` | `evalCert`'s tier, with `coveredFrom` and the series rule (`L(C)`, `CAPeriod`, consecutive numbers) |
| `CrlCovers` | `crlView.covers` with `certNamesPoint` and `parseIDP` (`audit/identity_idp.go`): a CRL with an issuing distribution point is evidence of absence only for a certificate whose own CRL distribution points name its URI; `evalCert` reads listings from every CRL and absence only from the covering ones |
| `Tally` | `agent.TallyApprovals`: an approver's first valid record, distinct approvers, `need` seats; on an escalation instance whose policy separates approvers, also the approvers the call's own gate counted (`ReasonSibling`; modelled in flows, not here) |
| `Anchor` | `AuditedStore.anchorIfGrown`: a write that grows the journal anchors once |
| `GateAnchorStep` | `AuditedStore.Reanchor` (the gate calls it before tallying a cert-bound decision no head covers) |
| `IssueCert`, `MisIssue`, `Revoke`, `CRLPublish`, `WithholdCRL`, `RollbackCRL`, `ClockTick`, `SkewHead`, `RevokeCA`, `RootCRL`, `WithholdRootCRL` | the CA, the root, the clock and the adversary: no Go code |
| `SubmitCert`, `GateOpen`, `DropRevoked`, `DropStale`, `Exec`, `Crash` | the certificate-bound approver's pull request: `CertApprover`, the gate's counting loop, and the pre-execution check (marked when it lands) |

### Properties

| Property | Kind | Statement |
|---|---|---|
| `IdentityBound` | invariant | a counted decision's leaf carries exactly the approver's identifier, was valid at `A(d)`, and the signed time was plausible |
| `RevocationSound` | invariant | when a decision was counted, no CRL the verifier had received, or published longer ago than `MaxAge`, listed its leaf with `E <= A(d)` |
| `FailClosed` | invariant | a decision counts only on status that was fresh and issued at or after `A(d)` |
| `NoBackdate` | invariant | a decision written after a head that already carries a time at or after the revocation never counts, whatever its `decided_at` or a later head's time says |
| `SeatPerPerson` | invariant | a passing tally rests on `K` distinct people (given the identifier-to-person map is injective and the name constraint holds) |
| `SeatPerIdentifier` | invariant | a passing tally rests on `K` distinct identifiers |
| `TerminalStable` | action property | a terminal tally never changes |
| `StaleNeverUncounts` | action property | a counted decision is removed only by a revocation with `E <= A(d)`, never by stale or missing status |
| `NoExecAfterKnownRevocation` | invariant | the call never ran on status older than `ExecAge`, nor while a counted decision's leaf was listed with `E <= A(d)` in a CRL the verifier had (or one old enough that it must have) |
| `FinalNeedsCompleteSeries` | invariant | a final decision has no listing with `E <= A(d)` in any CRL the CA published up to its witness |
| `AbsenceOnlyInWindow` | invariant | absence beyond `na` is evidence only from a CRL no later than the first published after `na` |
| `TallyClean` | action property | a tally forms only from decisions none of which the archive lists with `E <= A(d)` at that moment (`DropRevoked` is what lets a tally form past a revoked decision) |
| `DeadStaysOut` | invariant | a decision a revocation removed is in neither the counted set nor the tally |
| `NoExecAfterLeafTierRevocation`, `NoExecAfterCATierRevocation` | invariants | the two arms of `NoExecAfterKnownRevocation`: the leaf tier at `ExecAge`, the CA tier (the root's series) at `ExecAgeCA` |
| `EventuallyCovered` | liveness | a decision written while the gate waits is eventually covered by a head. It does not say the decision is then counted: a covering head that contradicts another (`NonDec`) or status that never arrives leaves the gate paused by design |
| `EffectNotReachable` and the `*NotReachable` probes | reachability | expected violated: the call runs; a decision is final; a revocation removes a counted decision; a tally rests on two seats; a decision counts beside a skewed head; a decision counts while the cache is behind the CA's series |

`RevocationSound` is checked with pruning on (`id-prune`, `id-prune-live`, `id-prune-time`): a CA that
drops an expired certificate's entry makes a CRL beyond `L(C)` silent about a revocation it once listed,
so the live count (and the pre-execution check) reads a CRL beyond `na` only if it is `L(C)` and shown
to follow its predecessor. With the first CRL beyond `na` withheld, the pruned CRL after it is not
`L(C)` and nothing counts or runs on it (`regress/prune-no-lc-count`, `regress/prune-no-lc-exec`). A
count with the pruned CRL present falls back to an earlier fresh CRL, provisionally, as `EvaluateStatus`
does. Since a listing in any received CRL revokes, a rollback (an older CRL delivered later) can no
longer make the count miss a listing; the number rule's remaining job in the Go code, refusing the
silence of a lower-numbered CRL dated later (a CA restored from a backup), is not modelled, so
`rollback-no-number` is gone and `NumRule` only shapes `snap`.

### Configurations

Pull requests (`ci`): two people and two identifiers, one or two certificates and decisions, up to three CRLs, a clock of 3 to 5 ticks. The nightly configurations widen the clock, the certificates and the CRLs. The times are TLC on a busy shared development machine: one worker per configuration, four at a time for the `ci` and counterexample configurations (as CI runs them on the 4-vCPU runner), and the default worker count (10) for the nightly ones, which the nightly job runs on 4 vCPUs in proportion.

| Config | Group | What | States | Time |
|---|---|---|---|---|
| `id-revocation` | ci | one certificate, one decision, three CRLs; the CA revokes with a past `E`; a CRL may be withheld or an older one delivered; freshness and the pre-execution check on, an older CRL may be delivered later. `RevocationSound`, `FailClosed`, `NoExecAfterKnownRevocation`, `IdentityBound`, `TerminalStable`, `StaleNeverUncounts`, `TallyClean`, `DeadStaysOut` | 269,258 | 8 s |
| `id-seats` | ci | two certificates, two decisions, two seats; a mis-issued certificate (the name constraint enforced) and an approver id that does not match the leaf. `IdentityBound`, `SeatPerPerson`, `SeatPerIdentifier` | 402,942 | 11 s |
| `id-prune` | ci | the CA drops an expired certificate's entry after one CRL beyond `notAfter`; a CRL may be withheld or an older one delivered; the live count and the pre-execution check read a CRL beyond `notAfter` only if it is `L(C)` and follows its predecessor (by number). The live invariants `RevocationSound`, `FailClosed`, `NoExecAfterKnownRevocation`, `IdentityBound`, `TallyClean`, `DeadStaysOut` | 817,688 | 53 s |
| `id-prune-live` | ci | the same with `CountLive`: a fresh CRL issued before `A(d)` may count (provisional), never one beyond `L(C)` | 829,648 | 53 s |
| `id-prune-time` | ci | the same with coverage by time: the CA publishes no more often than its declared period, and a CRL beyond `notAfter` is `L(C)` only within that period of its predecessor | 231,988 | 7 s |
| `id-partition` | ci | a CA that splits its revocations over two CRLs with issuing distribution points (`Partitioned`): absence for a certificate is read only from a CRL its distribution point names (`PartRule`), listings from every CRL; a CRL may be withheld or an older one delivered; `RevocationSound`, `FailClosed`, `NoExecAfterKnownRevocation` pass | 195,058 | 3 s |
| `id-partition-reach` | ci | reachability: a decision counts although the verifier holds a CRL of the other partition, which it does not read for absence (`PartitionSkipNotReachable` violated) | 11,112 | 1 s |
| `id-ca-tier` | ci | the CA tier: a root that publishes rarely and revokes the CA with a past `E`, a root CRL that may be withheld, the leaf's CRL at `ExecAge` and the root's at `ExecAgeCA`; `RevocationSound`, `FailClosed`, `NoExecAfterKnownRevocation` per tier | 1,056,618 | 9 s |
| `id-final-ca` | ci | the final tier with a CA tier (the leaf side one CRL, no series coverage): a final verdict needs a root CRL a window past `A(d)` and no root CRL listing the CA; `FinalNeedsCompleteSeries` over the root | 523,466 | 6 s |
| `id-final-ca-reach` | ci | reachability: a decision becomes final with a CA tier (`FinalNotReachable` violated) | 4,171 | <1 s |
| `id-validity` | ci | the CA issues the certificate at any time up to 2 with any `notAfter`; a head stamped out of order and a decided_at earlier than the true time try a decision before `notBefore`, after `notAfter` or beyond the grace: `IdentityBound` (rules 1 to 3), `FailClosed`, `NoBackdate` | 543,440 | 15 s |
| `id-seats-revocation` | ci | two seats (`K = 2`) with revocation and a gate crash: two certificates, two decisions, the CA revokes one with a past `E`, the gate may crash and recount; a revoked decision does not fill a seat in the tally, the tally is not recounted, the call does not run on a revoked leaf. `SeatPerPerson`, `SeatPerIdentifier`, `RevocationSound`, `NoExecAfterKnownRevocation`, `TallyClean`, `TerminalStable` | 714,004 | 36 s |
| `id-dead-skew` | ci | the non-decreasing head rule off: a head stamped earlier moves `A(d)` before a revocation; `DeadStaysOut` (the dead set keeps a removed decision from being counted again; `RevocationSound` and `NoBackdate` are what the non-decreasing rule protects) | 1,191,012 | 16 s |
| `id-crash-reach` | ci | reachability: the gate crashes after the terminal tally formed (`CrashAfterTallyNotReachable` violated) | 265,172 | 10 s |
| `id-crash-exec-reach` | ci | reachability: the call runs after the gate crashed and restarted (`ExecAfterCrashNotReachable` violated) | 382,230 | 16 s |
| `id-heads` | ci | two decisions, a head stamped out of order, a decided_at earlier than the true time. `NoBackdate`, `RevocationSound`, `IdentityBound` | 890,956 | 23 s |
| `id-final-number` | ci | the CA prunes an expired certificate's entry; the series is complete by CRL number. `FinalNeedsCompleteSeries`, `AbsenceOnlyInWindow` | 527,626 | 26 s |
| `id-final-time` | ci | the same with coverage by `nextUpdate` and the CA publishing no more often than its declared period | 128,528 | 6 s |
| `id-live` | ci | a decision written while the gate waits is covered by a head the gate asks for (`EventuallyCovered`, liveness) | 364 | <1 s |
| `id-final-reach` | ci | reachability: a decision becomes final (`FinalNotReachable` violated) | 1,945 | <1 s |
| `id-revocation-reach` | ci | reachability: a revocation removes a counted decision (`DropNotReachable` violated) | 62,570 | 1 s |
| `id-revocation-behind` | ci | reachability: a decision counts while the cache is behind the CA's series (`BehindCountNotReachable` violated) | 10,485 | <1 s |
| `id-seats-reach` | ci | reachability: a tally rests on two seats (`TwoSeatsNotReachable` violated) | 258,851 | 4 s |
| `id-heads-reach` | ci | reachability: a decision counts beside a head stamped out of order (`SkewedCountNotReachable` violated) | 6,908 | <1 s |
| `deep-revocation` | nightly | `id-revocation` with a clock of 5 ticks, two `notAfter` choices and two heads | 1,609,916 | 2 min |
| `deep-seats` | nightly | `id-seats` with revocation | 16,226,102 | 2 min |
| `deep-heads` | nightly | `id-heads` with three heads | 4,057,846 | 41 s |
| `deep-final` | nightly | the final tier with a clock of 5, three `notAfter` choices and four CRLs | 6,300,500 | 1 min |

### Counterexample configurations

Each is in `identity/regress/`, is the same model with one rule switched off by a constant, and must fail with its named property (TLC stops at the first violation, so the state count is the states explored until then and varies with the worker count). The passing configuration for the rule is the one named in the design note's table.

| Config | Violates | Rule switched off | States | Time |
|---|---|---|---|---|
| `withhold-no-fresh` | `RevocationSound` | no freshness rule: a withheld CRL leaves the gate counting on status that predates the revocation | 121,139 | 2 s |
| `backdate-by-claim` | `RevocationSound` | `E` compared with the signed `decided_at` instead of `A(d)`: a backdated decision signed after the revocation counts | 24,573 | 1 s |
| `stale-status` | `FailClosed` | no freshness rule: a decision counts on status older than `MaxAge` | 1,823 | <1 s |
| `skew-no-nondecreasing` | `NoBackdate` | no non-decreasing head-time rule: a head stamped before an earlier head pulls `A(d)` before the revocation | 219,804 | 3 s |
| `misissue-no-name-constraints` | `SeatPerPerson` | no name constraint: a certificate issued for another person's identifier gives one person two seats | 254,831 | 5 s |
| `misbind-no-idbind` | `IdentityBound` | a decision naming an approver id other than its leaf's identifier counts | 7,582 | <1 s |
| `no-dedup-seat` | `SeatPerIdentifier` | decisions counted instead of identifiers: one identifier under two certificates fills two seats | 13,743 | <1 s |
| `recount-terminal` | `TerminalStable` | a terminal tally recounted after a later revocation | 121,108 | 2 s |
| `stale-uncounts` | `StaleNeverUncounts` | stale status removes a decision that was counted | 64,125 | 1 s |
| `no-exec-recheck` | `NoExecAfterKnownRevocation` | no pre-execution status check: a decision counted before a revocation still authorizes the call, or runs on stale status (the stale arm of the property: no revocation occurs in the counterexample) | 64,127 | 1 s |
| `no-exec-recheck-revoked` | `NoExecAfterKnownRevocation` | the same without the check, with status never stale (`ExecAge` covers the run): a revocation published after the count still lets the call run (the revocation arm) | 121,110 | 4 s |
| `final-no-coverage` | `FinalNeedsCompleteSeries` | the N2 sequence: no series coverage, a CRL omitted from the middle hides a listing that a later, pruned CRL no longer carries | 24,969 | 1 s |
| `final-no-window` | `AbsenceOnlyInWindow` | the same series read for absence from a CRL later than the first one after `notAfter` | 11,820 | <1 s |
| `final-time-hourly` | `FinalNeedsCompleteSeries` | coverage by `nextUpdate` alone with a CA that publishes more often than its declared period does not show that nothing lies between two CRLs | 47,931 | 1 s |
| `prune-no-lc-count` | `RevocationSound` | the live count does not apply the `L(C)` rule: with the first CRL beyond `notAfter` withheld or unread, the pruned CRL after it counts a revoked leaf | 373,253 | 8 s |
| `prune-no-lc-exec` | `NoExecAfterKnownRevocation` | the pre-execution check does not apply the `L(C)` rule: a decision counted before `notAfter`, the CRL that lists the leaf withheld, and a pruned CRL satisfies the freshness check, so the call runs | 789,789 | 21 s |
| `partition-fail-open` | `FailClosed` | absence read from any CRL of the issuer (`PartRule` off): a decision counts on a fresh CRL of the other partition, with its own partition unheard from | 9,531 | 1 s |
| `partition-fail-open-revoked` | `RevocationSound` | the same: a certificate its own partition lists as revoked, in a CRL the verifier did not get and that is old enough that a fresh cache cannot have missed it, counts on the other partition's clean CRL | 46,848 | 2 s |
| `final-no-ca-tier` | `FinalNeedsCompleteSeries` | a final verdict ignores the CA tier: the root revoked the CA at or before `A(d)` and the decision is final on the leaf's series | 15,076 | <1 s |
| `exec-no-ca-tier` | `NoExecAfterCATierRevocation` | the pre-execution check does not require a fresh root CRL (the stale arm: the call runs on a root status older than `ExecAgeCA`) | 663,149 | 4 s |
| `exec-no-recheck-ca-revoked` | `NoExecAfterCATierRevocation` | no pre-execution check, with the ages covering the run: a root CRL published after the count lists the CA with a past `E`, and the call runs (the revocation arm) | 1,014,913 | 5 s |
| `tally-no-recheck-ca` | `TallyClean` | the tally forms without looking at the archive: a decision counted before the root's CRL listing the CA reached the gate is in the tally (the CA arm) | 902,519 | 3 s |
| `count-no-ca-tier` | `RevocationSound` | the count does not read the CA tier: a decision counts while the root's CRL lists the CA with `E <= A(d)` | 24,411 | 1 s |
| `exec-leaf-age-from-ca` | `NoExecAfterLeafTierRevocation` | the tiers' ages confused: the leaf's status is aged by the CA tier's longer age | 312,713 | 3 s |
| `tally-no-recheck` | `TallyClean` | the tally forms without looking at the archive: a decision counted before the revocation reached the gate is in the terminal tally | 77,588 | 1 s |
| `recount-dead` | `DeadStaysOut` | without the dead set a decision a revocation removed is counted again when a head stamped earlier moves `A(d)` before the revocation | 723,213 | 6 s |
| `no-anchor` | `EventuallyCovered` (liveness) | no gate `Anchor` step: a decision written while the gate waits is never covered, and the gate pauses for ever | 364 | <1 s |

### Limits

`limits/alias-two-seats` (252,489 states, 4 s; `SeatPerPerson` violated): the accepted limit that identifier-to-person injectivity is a bank-evidenced control. When two identifiers belong to one person (an alias), the name constraint allows a certificate for each and one person fills two seats; `SeatPerIdentifier` still holds. The design note says so, and the roster process is the control.

### Not modelled

- **`DistrustAfter` and a compromised CA.** One CA, one trust anchor and no intermediates: the
  per-certificate status of every chain member, the auditor's `-distrust` overlay and a forged
  certificate after a CA compromise are Go tests (test plan 12 and 14), not model 15. (`MisIssue` shows the
  effect of a CA ignoring the name constraint.)
- **CRL partitions.** `Partitioned` models a CA with two partitions that alternate (odd CRLs carry the issuing
  distribution point of partition 1, even CRLs that of partition 0), a certificate's distribution point naming
  one, with the series coverage by time (`Cov` is not `"number"`: the model indexes CRLs globally, while the Go
  code numbers per partition). What the Go code adds is a fixed-URL match on bytes and the refusal of every other
  IDP, which is test plan, not model. Delta CRLs are not modelled, so the rule that a delta is never merged with a
  partition's base, and that a certificate with several points takes status from any covering CRL, are Go tests
  (`TestUnscopedDeltaIsNotMergedWithAPartitionBase`, `TestSeveralPointsAreAlternatives`).
- **`RoutineGrace` (0), `ClockTolerance` (0), OCSP, delta CRLs, `certificateHold`,
  `expiredCertsOnCRL`, the `W'` cut and the `MinW` floor, `CountLive`'s provisional tier, and an
  independent time source (RFC 3161).** `CountLive` is a switch, on only in `id-prune-live`.
- **Who held the key.** A stolen key and a genuine one are the same action.
- **Durations.** Time is a small integer clock: `Period`, `MaxAge`, `ExecAge`, `Skew` and `Grace` are
  small numbers, so a relation between them that the integers cannot express is not covered.
- **Liveness beyond the Anchor step.** The pause for stale or missing status is by design (the gate
  waits); `EventuallyCovered` here is only that a decision with no covering head gets one. That the
  gate then counts it is not proved: a contradictory covering head leaves it paused.
  The property assumes weak fairness of the application's write path (`Anchor`) and of the gate's
  anchor step (`GateAnchorStep`), that is, that the signer eventually succeeds. Model 1b's
  `NoStuckPause` (`~badPause`) is a different property: the gate never pauses while the approvals
  already in meet the policy.
- **What a crash loses.** `Crash` models the gate's counted set and wait; the process, the store and
  the tool call are model 1b's and model 10's. A crash during the call is the unknown-outcome path
  (models 9 and 13), not here.
- **One clock.** The CA, the verifier and the gate share one clock, so skew between them is not modelled
  (`Skew` bounds `decided_at` against the head only). Time is advanced only by `ClockTick`.
- **Atomic execution.** `Exec` is one step with its check, so a revocation between them is not modelled.
- **Issuance time.** `IssueMax` is 0 in the revocation and seat configurations; `id-validity` is the one
  that issues later (certificates issued at any time up to 2). Leaf reissue and rotation are model 1b's
  two leaves of one approver, not model 15's.
- **Covered but uncountable.** A decision under a contradictory head (`NonDec`) is covered and never
  counted (reachable): by design the gate pauses.
- **Revocation latency.** The `ExecAge` race (a revocation between the pre-execution check and the call)
  is the published latency bound, not a property.

Bounds: two people and two identifiers, one or two certificates, one or two decisions, up to three
CRLs and three heads, and a clock of 3 to 5 ticks (the `ci` configurations); the nightly ones widen
each.

### Keeping model 15 and the code in step

`modelsync` holds the regions above to the map. The certificate-bound approver's pull request marks
`SubmitCert`, `GateOpen`, `DropRevoked`, `DropStale` and `Exec` where its code lands and adds the Go
refinement test: the same scenarios through `TallyApprovals` with the standard-library CA, the counted
set compared with the model's, trace by trace, as the other models do.

## What the bounds do not cover

Model 14: two processes (three nightly) of one deliverer (two in `notify-slots`), one event per
standalone configuration (two event keys on one trail in `deep-compose-leased`), one recovery
episode (two nightly, in one process), two requests a round, and up to three faults among a crash, a
lost reply, a trail append error, a failed request and a claim that lapses mid-round on pull
requests (all five at once nightly); the composition with model 10 at its `life-resolve` bounds
(`life-leased` and a one-run approval nightly). The all-clear is a second key on the trail, so its
configurations use one process-crash or one lost reply and a claim lapse, not all three at once, and
leave recovery_failing's all-clear and the composition with model 10 out. Times are abstract steps, so any relation between a
claim's two minutes, the deadline's five and `D`'s fifteen is covered. A bug that needs two events
interleaving in the standalone model with faults, two concurrent episodes, or more than two of one
fault is outside the check. Two events at once outgrew a nightly run (over 55 million states with
one crash); the protocol keeps a key's state in its own records, and keys share only the trail's
positions and the deliverers' time, which `deep-compose-leased` exercises. The overdue notice is
modelled in `notify-notice`, `live-notice`, `live-notice-long`, `deep-notice`, `deep-live-notice`
and the notice regressions and limits, and left out of the other configurations (it adds a tenfold
state space and does not change how the event itself is delivered) and of the composition with model
10 (its steps, like every notify step, leave model 10's variables as they are). Durations are not
checked: that a round's calls, backoff and acknowledgement fit inside its claim, and the clocks
within the skew margin, are assumptions (N2 and N3 are where the core's arithmetic does not meet
them).

Model 13: one call, two drivers, attempts 0..2 (0..3 nightly), one crash (two nightly), one
provider, and one grant of fresh probes. A bug that needs three drivers, or two calls sharing a
provider key, is outside the check.

Model 12: one or two sessions, two handles in one or two processes, two or three callers (one
message each, with redeliveries), turns of one to four model calls, one of each fault on pull
requests (two error replies nightly), and one `Cancel`. A bug that needs three handles, two
concurrent Send turns of different messages on one session (the start claim refuses the
second), or more than one crash is outside the check.

Model 11: one turn per run, calls one at a time, trees of up to four runs and three levels, two
root grants and a clock of three ticks, and up to three of each fault nightly. A bug that needs
two concurrent sibling delegations, a second model turn, or more than two rotations of the
bound grant is outside the check.

Model 9: one turn of one or two calls, two invocations of the base handler per call at a time,
one extra invocation on pull requests, one of each fault (two error replies nightly). A bug that
needs three concurrent invocations of one call, or a second turn, is outside the check.

Model 10 adds: one or two recovery workers at concurrency 1, up to three runs (four in the pickup
measurements), one or two calls per run, one error reply, one crash and one stall per run of the
checker. For P14: one `Cancel` and one `Status` call, of one run; one later caller (`Resume`)
choosing among three option sets; a tool filter that drops one call's tool; turn limits of one
to three calls. The pickup bound is measured for a TTL and an interval of 2 ticks and up to three halted
runs; the growth it shows (about one halted run's visit per halted run) is an observation at those
bounds, not a proof for larger ones.

Model 1b adds: three approvers and a policy of 2 of 3 (tightened to 3 or loosened to 1 by a
redeploy), up to three decisions and two `Approve` calls, one call. A bug that needs more
decisions than that, or two gated calls whose approvals interact, is outside the check. The
certificate-bound configurations use two leaves of one approver, up to three or four decisions,
one or two decision times and chains, and one crash; the revocation is a predicate that turns false
at any step, so its effective time, the status data and the time rules are model 15's, not 1b's.

Two drivers (three in `deep-drivers`, nightly, with one error reply), one crash, one
cancellation, up to two error replies per run on pull requests (three in the F3 configs) and
four nightly; one call except in the intent configurations.
Calls interact only through the fault budgets and the id pool, so two independent calls add no
behavior the one-call configurations miss. A bug that needs more than these is outside the check,
except for the properties model 1's inductive invariant proves: for those, the depth is
unbounded and any number and mix of faults is covered within its configurations' drivers,
processes, calls, attempts and claim ids (claim ids are never reused, so the pool bounds the
number of claims) ([Apalache results](#apalache-results)).

## Model 16: the kill switch

`stop/Stop.tla` checks the rules of the kill switch ([docs/design/kill-switch.md](../../docs/design/kill-switch.md)),
in plain TLA+. The control log holds stops, one lifter's lift, one lifter's approval of a policy
transition, and evidence of a change of mode; the effective state is a fold of the log (`EffC`,
`Eff`), which `StopControl.State` implements. A call claims an attempt, reads the log after the
claim, and starts only if no covering stop is active in what it read; a stop that is read makes the
attempt not started, so it is claimed again. A call with a marker and no result is halted for good:
nothing in the model starts it again.

### What is modelled

- **The mode is the process's configuration** (`Cfg`), never the store's. A basic process trusts
  the store: any set is a stop, one lift lifts it, and policy and mode records change nothing. An
  audited process counts a record only if it is signed by an approver the policy in force enrols
  (`Unforgeable`: only an enrolled key signs; the forger signs nothing); plain and unsigned records
  change nothing. Mode records are evidence only (`ModeRecordsEvidence`).
- **Policy transitions.** The policy in force starts at the root the process trusts (policy 1; an attacker's own root, policy 0, never starts the chain, `TrustRootOnly`) and advances
  when a quorum of lifters of the policy in force have approved the next one (`pol` records); each
  record is judged under the policy in force at its position, so a stop set under policy 1 stays in
  force after a transition that offboards its setter, and an offboarded lifter's earlier lift no
  longer counts. The process pins one policy (`Pin`) and walks the chain from the root: stops set
  under policy 1 are in force whatever it pins, and until the walk reaches its pin the stops are
  unknowable (`Unk`); a forged record never makes an audited process whose pin is reached unknowable (`NoSpuriousUnknowable`). A process that does not follow the chain drops the earlier stops silently
  (`AgreesWithChain`).
- **Deployments.** A record names its deployment (`dep`); an audited process ignores records for
  another (`ForeignNoEffect`).
- **A basic process on an audited deployment** does not lift a stop set under a signed record on a
  plain lift, and its stops are unknowable while one is active (`BasicSignedStopNeedsSignedLift`).
- **Two stops**, each covering a set of calls (`CoverOf`); a lift names its stop. Lifting needs
  `QuorumOf` distinct lifters of the policy in force and, with `NeedsOther`, one who is not the setter.
- **The audit trail** (`WithTrail`), a sequence in write order. A signed record is written in two steps. A stop goes to the control
  log first, so it is in force at once, and to the trail second. Every other record (a lift, a transition,
  the root, a mode change) goes to the trail first, so none is in force without its evidence
  (`EffectiveImpliesTrailed`). Before a trail-first record the control catches the trail up (`CaughtUp`: every
  signed log record is on the trail), so the trail never holds a lift ahead of its stop. A crash between the two
  steps leaves the first (`WriteCrash`; a crashed lift stays on the trail, unapplied), and `Reaudit`
  appends, in log order, what the control log holds that the trail lacks; a writer with store access can write
  unsigned records straight into the control log (`Forge`).
- **A call**: `Claim`, then the check (`ReadOk`: a synchronous read of the whole log, or without
  `SyncRead` any earlier prefix; `ReadFail`: held under `FailClosed`, else it proceeds), then
  `Begin`, which can follow a stop committed after the read (the call is in flight and finishes),
  then `Finish`. A crash with a marker and no result halts the call (`Crash`).
- **Generations** (`SetInsertable`, `GenRule`). A set is named by its stop key (`ScopeOf`: the target and the compensation, so a stop that holds compensation is never refused because a weaker one is in force: `StricterNeverRefused`) and a generation. A writer reads the control run up to some point (any prefix: it may be stale); if a stop is in force for the key in what it read it reports "already stopped" and writes nothing; otherwise it names the record by the key and one more than the greatest generation it saw, and the insert fails if that name is taken (a writer that read the same state chose the same generation, so exactly one succeeds, and the loser reads again and finds the winner's stop in force). `OneActivePerScope`: two stops of one key are never in force together. Without the rule (`GenRule = FALSE`, a set named by its own content) two concurrent writers both land (`regress/no-generation`). A writer with store access and no key may take names (`Squat`, `junk`, at most `MaxJunk`): an entry that is not a stop moves no generation (`NextGen` steps over it), and when no generation is free the set is written under its content-derived name (`Backstop`; generation 0), which no one can have taken: `SetNeverBlocked`, a stop can always be set when none is in force for its key. A backstop stop can duplicate one written at the same moment, the safe direction, so `OneActivePerScope` is checked without squatters. A forged record that decodes takes its name and an unsigned set in an audited process is ignored by the fold. The fold is unchanged: records written before generations are read as before.
- **Modelling limits**: at most one write crashes between its two steps (`MaxWriteCrash = 1`) and a record is inserted into the control log once. More crashes would grow the trail without adding a kind of state (the crashed records are the same ones), so the bound keeps the state space finite; a second crash is covered by the Go tests (`TestStopTrail_WriteOrderAndFailure`, `TestVerifyStops_UnappliedRecordsAreNotForgeries`, `TestVerifyStops_SupersededRecords`), not by the model. A lift's, transition's and mode record's name is content-derived, so a record of those kinds is inserted once; a set's name is its scope key and generation (below), and its insert is once-only too.
- **Not modelled**: forks, rollbacks and competing roots of the policy chain (Go tests; each makes the stops unknowable), the "stops unknowable" signal for records that do not verify (a Go test), scope matching (a pure function, unit-tested), the reader's staleness bound in
  time (the model is the case of a maximum staleness of 0; the bound is an engineering figure of the
  Go code, and a bounded cache is covered by the Go tests when the switch lands), a split of the
  lifters over different transition documents (a Go test), and the cached checks (a drive's start, a turn's start, a call before its
  claim), which only add earlier holds.

| Property | Kind | Statement |
|---|---|---|
| `AtMostOnce` | invariant | the effect starts at most once, whatever the stop, the lift and the crashes do |
| `StartedSawNoStop` | invariant | a call that started read the log at or after its claim and saw no covering stop |
| `ForgedNoEffect` | invariant | in an audited process a record that is not signed changes nothing |
| `ModeRecordsEvidence` | invariant | a mode record in the store changes nothing, in any process |
| `LiftNeedsQuorum` | invariant | an audited lift is by a quorum of lifters of the policy in force, one not the setter when `WantOther` |
| `AgreesWithChain` | invariant | an audited process's stops agree with the fold that follows every transition from the root, or it says they are unknowable |
| `NoSpuriousUnknowable` | invariant | an audited process whose pin the chain has reached is never made unknowable by a record that does not verify |
| `EffectiveImpliesTrailed` | invariant | with a trail, no signed record that is not a stop is in the control log unless it is already on the trail |
| `TrailAgreesWithLog` | invariant | once every write has finished and the trail holds exactly the log's signed records, the trail's fold equals the log's |
| `ForeignNoEffect` | invariant | a record for another deployment changes nothing in an audited process |
| `BasicSignedStopNeedsSignedLift` | invariant | a basic process does not lift a stop set under a signed record on a plain lift |
| `OneActivePerScope` | invariant | two stops of one key (scope and compensation) are never in force together: a concurrent duplicate is refused at the once-only insert |
| `SetNeverBlocked` | invariant | a stop can always be set when none is in force for its key and its own (content-derived) name is unused: a keyless squatter that takes names cannot leave it without a name to be written under |
| `StricterNeverRefused` | invariant | a set request is refused ("already stopped") only when a stop in force for its target is at least as strict: none is refused while every stop in force for its target is weaker (a stop that holds compensation is stricter than one that lets it run) |
| `StopsNeverDropped` | property | a stop never goes back: none, active, lifted |
| `OnlyBeginFires` | property | only a call's `Begin` starts the effect: a stop, a lift, a transition or a mode record never does |

### Model-code map

<!-- modelsync: no-code stop Finish Crash Refire Relift WriteCrash Forge -->
<!-- modelsync: map stop -->
| Model action | Go code |
|---|---|
| `ApplyC`, `EffC` | `StopControl.State` (`agent/stop_control.go`): the fold, with `countLifts` (`Relift`) |
| `Write`, `StartWrite`, `FinishWrite` | `StopControl.write` (`agent/stop_control.go`): a record is written to the control run, and with a trail in two steps in the order the model has (a stop to the control run first; every other record to the trail first); a set's insert is once-only under its scope key and generation (`SetInsertable`; `SetStop` reads, finds the stop in force or the next generation, and on a lost insert reads again) |
| `Reaudit` | `StopControl.Reaudit` (`agent/stop_trail.go`): the records the control run holds that the trail lacks are appended |
| `WriteCrash`, `Forge` | no Go region (a crash between the two writes, and a write straight into the control run by someone with store access) |
| `Claim` | the claim of a call's attempt marker (`agent/loop.go`, `claimNextAttempt`): the stop check follows it |
| `ReadOk`, `ReadFail` | the check after the claim and before the call begins: `StopSwitch.view` and `Hold` (`agent/stop_switch.go`), called from `postClaim` (`agent/endmarker.go`) and from the tool handler after the pre-execution gate (`agent/toolexec.go`); a failed read holds the call under the staleness bound |
| `Begin` | the call begins (`beginCall`, `agent/toolexec.go`): a stop committed after the read leaves the call in flight |
| `Finish`, `Crash`, `Refire` | no Go region (a call's end, a crash, and a counterexample rule) |
| `Relift` | inside the fold: the lift rule is evaluated again under a new policy |

### Configurations

| Config | Group | What |
|---|---|---|
| `stop-audited` | ci | an audited process, one stop and one call, quorum 2, three records |
| `stop-q1` | ci | quorum 1 with the setter rule |
| `stop-basic` | ci | a basic process: plain records stop and lift; policy and mode records change nothing; a signed stop needs a signed lift |
| `stop-rotation` | ci | a policy transition: stops set under policy 1 stay in force |
| `stop-pinned` | ci | a process pinned to policy 2 walks the chain from the root; unknowable until the walk reaches its pin |
| `stop-replay` | ci | records signed for another deployment change nothing |
| `stop-attacker-root` | ci | an attacker with keys of their own writes a root and a transition into the pinned policy: only the trusted root starts the chain |
| `stop-trail` | ci | the write order with a trail, with a crash between the two steps and a store writer |
| `stop-trail-agree-reach` | ci | reachability: a quiescent trail of more than one record that agrees with the log (`QuiescentAgreeNotReachable` violated) |
| `stop-trail-reach` | ci | reachability: a stop in force whose trail write has not happened (`UntrailedStopNotReachable` violated) |
| `stop-two-stops` | ci | two stops and two calls: each stop holds only its own call |
| `stop-same-scope` | ci | two stops of one key (scope and compensation), one call: a concurrent duplicate is refused at the insert, so at most one is in force (545,043 states, 13 s) |
| `stop-stricter` | ci | two stops of one target, one that lets compensation run and one that holds it: the stricter is never refused because the weaker is in force; both can be in force (559,421 states, 11 s) |
| `stop-squat` | ci | a squatter takes up to two names under the stop key: a stop can still always be set (the next free generation, else the backstop's content-derived name) (56,088 states, 5 s) |
| `stop-same-scope-reach` | ci | reachability: a second stop of the key after the first is lifted (`SecondSetNotReachable` violated) |
| `stop-blocked-reach` | ci | reachability: a call reads a stop and is not started (`BlockedNotReachable` violated) |
| `stop-lift-reach` | ci | reachability: an audited lift by a quorum of two (`AuditedLiftNotReachable` violated) |
| `stop-rotated-reach` | ci | reachability: policy 2 in force with a policy-1 stop active (`RotatedNotReachable` violated) |
| `deep-stop-trail` | nightly | the write order with a trail at three records and one crashed write, every kind of record in play (584,224 states, 13 s) |
| `deep-stop-trail-slp` | nightly | the same at four records with only stops, lifts and policy transitions in play: a lift judged under the policy in force after a rotation, and a pending approval re-applied after later writes (8,338,462 states, 3 min) |
| `deep-stop` | nightly | the audited process at four records |

Which kinds of record each configuration has in play (`UseKinds`): every configuration has all four of a
stop, a lift, a policy transition and a mode record (as signed records, plus unsigned and forged ones) except
`deep-stop-trail-slp`, which narrows them to stops, lifts and transitions to reach four records. The
interactions between a stop, a lift and a transition are therefore covered at three records by the CI
configuration `stop-rotation` (the policy in force at each record) and `stop-trail`, and at three and four
records by the nightly `deep-stop-trail` and `deep-stop-trail-slp`. The trail configurations (`stop-trail`,
`deep-stop-trail*`) have one crashed write (`MaxWriteCrash`); a record is inserted into the control log once.

### Counterexample configurations

Each is in `stop/regress/` and must fail with its named property:

- `no-check` (`StartedSawNoStop`): a call that does not read the log after its claim starts under a stop committed before it.
- `stale-read` (`StartedSawNoStop`): a call that reads an older prefix than its claim does the same: why a side-effect call reads synchronously.
- `fail-open` (`StartedSawNoStop`): a failed read that does not hold the call: a partition from the log defeats the stop.
- `plain-in-audited` (`ForgedNoEffect`): an audited process accepts a plain record.
- `lift-by-setter` (`LiftNeedsQuorum`): the fold does not require a lifter other than the setter (quorum 1).
- `mode-from-store` (`ModeRecordsEvidence`): the store decides the mode: one forged mode record flips a basic process to audited, which then ignores every plain stop and lift (found in the review of #393).
- `no-chain` (`AgreesWithChain`): a process that does not walk the chain from the root drops a stop set under policy 1 silently (found in the review of #393).
- `unknowable-on-forgery` (`NoSpuriousUnknowable`): one forged record makes an audited process's stops unknowable, so a store-write attacker pauses every covered call (the lead's review of fac3710c).
- `untrusted-root` (`AgreesWithChain`): a stored root the process does not trust starts the chain: an attacker's root plus a transition into the pinned policy drops the genuine stops silently (found in the review of #393).
- `apply-reorders` (`TrailAgreesWithLog`): a pending trail record is re-applied after later writes, so the control log holds it after records the trail has behind it and the two folds differ: found by the model while the stop trail was reviewed, and why `ApplyPending` applies only the records at the end of the trail.
- `no-catch-up` (`TrailAgreesWithLog`): a lift goes on the trail without the catch-up: after a stop whose trail write failed, the lift is on the trail ahead of its stop, Reaudit appends the stop behind it, and the trail folds to a stop shown in force (found in the review of the stop trail's PR).
- `lift-store-first` (`EffectiveImpliesTrailed`): a lift written to the control log before the trail is in force without its evidence (asked for in the review of the stop trail's PR).
- `no-dep-check` (`ForeignNoEffect`): the fold ignores the deployment ID, so staging's records take effect in production (found in the review of #393).
- `basic-plain-lift` (`BasicSignedStopNeedsSignedLift`): a basic process on an audited deployment lifts a signed stop on a plain lift (found in the review of #393).
- `no-generation` (`OneActivePerScope`): a set named by its own content, not by its key and a generation: two operators who stop the same scope at once both land, and the scope is in force twice (asked for after the review of the stop command).
- `no-comp-in-key` (`StricterNeverRefused`): a key that leaves the compensation out refuses a stop that holds compensation because a weaker one is in force, which weakens the operator's intent mid-incident (asked for in the review of the generation rule). It shows the property is not vacuous (two states, not a deep interleaving).
- `no-backstop` (`SetNeverBlocked`): without the content-derived fallback a squatter who takes the generations leaves a stop with no name to be written under, and a keyless writer can stop the kill switch from being set (found in the review of the generation rule).
- `lift-refires` (`AtMostOnce`): a lift starts a halted call again, and it fires twice.

## Model 17: the cap ledger

`caps/Caps.tla` checks the cap ledger of the design note
[untrusted content and amount caps](../../docs/design/untrusted-content-and-amount-caps.md) (section
6.5), in plain TLA+. A ledger is a reserved journal run of dense, insert-once slots `slot:0`,
`slot:1`, ..., one per window; a slot is a reserve or a release and carries `cum_after`, the
window's total after it. A driver that reserves reads the ledger, takes the last slot's `cum_after`,
and inserts `slot:n+1`; the store has one winner per name, so two drivers that read the same last
slot race for the same name, exactly one wins, and the loser reads again. The model is written
before the ledger code (PR4 of the build plan), so it is the specification the code is held to.

### What is modelled

- **The store, as two requirements.** A1: an insert of a taken name fails (one winner per name).
  A2: a reader sees a prefix of the ledger, so its last slot is well defined. The model assumes both,
  as the `agent/storetest` suite checks them for MemStore, SQLite, Postgres and `AuditedStore`; two
  regressions break one each (`store-no-a1`, `store-no-a2`) and show what each is for. A read is a
  prefix read at one instant and the insert is a separate step, so every interleaving of the read,
  the insert and another driver's insert is explored.
- **Reserve** (`Read`, `Insert`): read the ledger; if a live slot carries this attempt it is the
  reservation (the lookup); else `cum_after' = cum_after + amount`, refused when it exceeds the
  limit and the attempt has no waiver (`WaiverOf`); else insert at `n+1`, and on a lost insert read
  again. A slot over the limit is written only for a waived attempt and is marked `over`.
- **The intent and the window** (`Start`, `Check`, `IdxInsert`, `Intent`). Before the first slot the
  driver writes `cap-intent` (insert-once, in the run's own journal) holding the window, derived
  once from its clock (`now`, which `Tick` moves to the next window). A driver that finds an intent
  at `Start` (a re-run, a resume, a second driver) reads the window from it and never derives it
  again. The clock bound is checked only when the intent is first written: the driver's window must
  not be earlier than the newest window in the index run, nor more than `Bound` later, else the
  reserve is refused; the window is inserted into the index before the intent is written. The
  ledgers of several windows (`MaxWin`) are modelled, so a slot in the wrong window is visible.
- **Attempt identity.** Attempts are given identities. The model's assumption is that distinct calls have distinct attempt identities, resting on the four-part encoded key (run, root, tool-use id, attempt id) the code builds: a tool-use ID is unique only within a run, so a sub-agent that reuses its parent's is a different attempt. An attempt of a tool that is not retry-safe (`Marked`) has an exclusive claim
  before the reserve (`Start`): only the driver that won it reserves and begins, and a re-run finds
  the marker and halts, so after a crash its slot stays counted. An attempt of a retry-safe tool (an
  `Idempotent` write, not `Marked`) has no claim: its attempt is the tool-use ID, and any number of
  drivers and re-runs reserve it, find the live slot by the lookup and begin.
- **The call's began word, the loop and the release** (`Begin`, `LoopSeal`, `Void`). Every invocation
  of a marked call's handler shares one began word (`bw`: none, yes or sealed). The first
  invocation's `Begin` moves it to yes; a second invocation (`Reinvoke`: a middleware's second
  `next`) finds the slot by its lookup, then finds yes and is refused (`errReinvoked`), which
  releases nothing, because the tool began. The loop (one per marked attempt, `Loops`) acts after the
  chain returned: `LoopSeal` moves the word from none to sealed, which is the proof that the tool
  never began and never will, then reads the ledger, releases the live slot of the attempt (a release
  slot, inserted by the same protocol, after a dedupe scan) and voids the attempt
  (`recordNotStarted`): release before void. A release never comes from a handler's own proof that
  it did not begin (`release-by-invocation`).
- **A handler that reserves late.** A handler still running when the loop sealed can reserve
  afterwards; its begin is refused (the word is sealed), and its slot is a leak. `LoopStray` is the
  loop's other paths, which seal and void without a release. A leak stays counted until `Reconcile`,
  run by any finished driver (`Recover`, `bide audit caps`), releases it in the window the attempt's
  intent names; two reconcile passes over one slot race, and the slot is released once.
- **ResolveHalt** (`LoopResolve`, decision 10 as amended). A resolution "did not happen" of a halted
  marked attempt records a result and releases nothing: the slot stays counted and reconcile does not
  touch it, so a window only over-counts. The release the first draft of decision 10 had rests on the
  resolver's premise that no driver can still run the attempt; with a stalled winner that begins
  afterwards it is an undercount, the finding `resolve-live-winner` (Bug `resolve-live`).
- **A retry-safe attempt is never released.** `ReleaseUnmarked` is FALSE in every passing
  configuration. A driver's own cancel of a retry-safe attempt (`Cancel`, `ReleaseUnmarked` TRUE) is
  the finding `release-unmarked`: another driver of the same tool-use ID may have begun. The note's
  section 6.5 says so.
- **Stale reads** (`StaleReads`). A read is a prefix of any length, not only all of the ledger; a lookup
  in a stale prefix misses a later slot, and the insert at the prefix's length then loses (A1).
- **Faults.** `Crash` is a crash or a re-run of the call (a retry, a resume, a middleware's second
  `next`) at any step: the driver's local state is lost and it starts again. Crashes, cancels, stray
  voids, reconcile passes and clock ticks have finite budgets (`MaxCrash`, `MaxCancel`, `MaxStray`,
  `MaxRecon`, `MaxTick`), and there is no fairness: the properties are safety properties.
- **Not modelled**: amount parsing, the key digest and the segment encoding (tested and fuzzed in
  Go), the `cap-reserve` record (the audit record; recovery does not depend on it), the store's own
  implementation (A1 and A2 are assumed), where a waiver comes from, and the rewriting of arguments
  after the decision point (C7, tested in Go).

| Property | Kind | Statement |
|---|---|---|
| `NoOvershoot` | invariant | the sum of the live reservations of a window never exceeds the limit but by a waived slot: the slots without a waiver stay within the limit, and a total over it holds a live waived slot |
| `Dense` | invariant | a ledger has no gap: its slot names are 0..k-1, so no slot at `n+2` exists before `n+1` |
| `CumExact` | invariant | each slot's `cum_after` is the slot before it plus (a reserve) or minus (a release) its amount |
| `ExactlyOnce` | invariant | an attempt has at most one live slot, in every window |
| `ReleaseOnce` | invariant | a slot is released at most once |
| `NeverUndercount` | invariant | an attempt whose tool began holds a live slot: no release, rollback or other, takes it back |
| `IntentStable` | invariant | an attempt's window never changes after its intent: every slot of an attempt with an intent is in the intent's window, and so is every read and write of a driver past the intent |
| `IndexCoversIntents` | invariant | the window of every intent is in the index: the index is written first |
| `IntentChecked` | invariant | the clock bound held when an intent was written: its window is not earlier than the newest recorded window, and not more than `Bound` later |
| `ResumedNeverClockRefused` | invariant | a call that resumes with an intent is never refused by the clock check, which runs at the first intent only |
| `ReleaseBeforeVoid` | invariant | a marked attempt is voided only after its release, unless the void was written with nothing to release, by another path, or after a reserve that came after the seal (stray): the reconcile pass releases those |
| `SlotBoundNotHit` | invariant | the ledger's name bound (`MaxSlots`) is never hit, so a bound that is too small is a configuration error and not a result |

`TypeOK` is the type check. The vacuity check is `EffectNotReachable` (a call began), and each
configuration names the further effects it reaches (`ContendedNotReachable`: an insert lost its race
and the driver read again; `FoundNotReachable`: a lookup found a live slot;
`LimitedNotReachable`, `WaivedNotReachable`, `ClockNotReachable`, `ResumedNotReachable`,
`ReleasedNotReachable`, `VoidedNotReachable`, `ReconciledNotReachable`,
`TwoWindowsNotReachable`, `ReinvokedNotReachable`, `SealedNotReachable`, `ResolvedNotReachable`) in `VACUITY-ALSO` lines, which `check.sh` runs as invariants TLC must
report violated.

### Model-code map

The ledger is `internal/capledger` (PR4 of the build plan); the call-site actions (the began word, the void, a second invocation) land with the wiring of PR6 and PR7 and stay in the no-code list until then, when each gets a `protocol:caps` region.

<!-- modelsync: no-code caps Cancel LoopStray LoopResolve Void Finish RollbackCredit Crash Tick -->
<!-- modelsync: map caps -->
| Model action | Go code |
|---|---|
| `Start`, `Check`, `IdxInsert`, `Intent` | `Ledger.window` (`internal/capledger/reserve.go`): read the `cap-intent`, else check the clock bound against the index run, insert `win:<id>`, then write the intent |
| `Read`, `Insert` | `Ledger.insertSlot` (`reserve.go`) and `Ledger.release` (`release.go`): the ledger read, the lookup, the `cum_after` check and the insert at `n+1` |
| `LoopSeal` | `NewSeal`, `NewSeals` and `Ledger.Release` (`internal/capledger/release.go`): a release takes a `Seal`, made only by a successful compare and swap of the began word; `Agent.releaseCaps` (`agent/caps_ledger.go`), called by the tool chain's closing code in `agent/toolexec.go` once the chain returned and the handler was reached, seals the word and releases each marked reservation of the call before any void |
| `LoopStray`, `Void`, `Cancel` | the loop after the chain returned (`closeCall`, the began word `beganSealed`, `agent/toolexec.go`) and the not-started paths (`recordNotStarted`, `callRefusedClosed`): seal, release, then void; `Cancel` is the unsafe driver-side release (no Go region) |
| `LoopResolve` | `ResolveHalt` (`agent/halt.go`): a halted attempt recorded as not happened; no release |
| `Reconcile` | `Ledger.Reconcile` (`internal/capledger/release.go`), run over every cap ledger by `reconcileCaps` (`agent/caps_ledger.go`) from `Recover` (`agent/recovery.go`); `bide audit caps` will run it too |
| `Begin` | `reserveCaps` (`agent/caps_ledger.go`), called in the tool handler (`agent/toolexec.go`) after the attempt claim and before `beginCall`: the reserve precedes the begin |
| `Reinvoke` | a second invocation of the handler is refused (`errReinvoked`, `agent/toolexec.go`) and reserves nothing more |
| `Finish`, `RollbackCredit`, `Crash`, `Tick` | no Go region (a call's end, a counterexample rule, a crash or re-run, the clock) |

### Configurations

On every pull request and in the merge queue (`ci`, `regress`, `finding`). States are distinct
states; times are TLC's own with one worker on a loaded development machine (Apple Silicon), so they
are an upper bound for the runner.

| Config | Group | What |
|---|---|---|
| `caps-clock-far` | ci | A driver whose clock is two windows ahead of the newest recorded one, with a bound of one, is refused at its first intent. (93 states, 3 s) |
| `caps-clock-resume` | ci | A call that is re-run after another driver recorded a later window resumes with the window of its intent: the clock bound is not applied to a resume, so it is not refused and keeps its (earlier) window. (964 states, 5 s) |
| `caps-clock` | ci | A driver whose clock is a window behind the newest recorded one is refused at its first intent (and the window it did not take is not in the index); the other is not. (129 states, 3 s) |
| `caps-late-reserve` | ci | A handler still running reserves after the loop sealed and voided the attempt: the slot is a leak, refused its begin, and the reconcile pass releases it. (55 states, 3 s) |
| `caps-limit` | ci | Two drivers, amounts of 2 against a limit of 3: the second is over the limit, takes no slot, and the action applies. (192 states, 5 s) |
| `caps-marked-mixed` | ci | A marked attempt (released by its loop) beside a retry-safe one (never released), two drivers: the release of one attempt races the reserve of the other, and both keep the total within the limit. (2727 states, 9 s) |
| `caps-marked` | ci | Marked attempts (an exclusive claim): the loop seals the call's began word, releases the slot of a call that did not begin and voids it; a call that began is never sealed, so never released; a crash leaves the slot counted, and a re-run halts on the marker. (15294 states, 23 s) |
| `caps-race` | ci | Two drivers reserve different attempts against one window and race for the same slot name: one wins, the other reads again and takes the next; the total never exceeds the limit. (300 states, 5 s) |
| `caps-reconcile` | ci | A void written without a release leaves the slot counted; two finished drivers run the reconcile pass over it at once: the slot is released once (the dedupe scan). (1091 states, 8 s) |
| `caps-reinvoke` | ci | The claim winner's handler is invoked a second time (a middleware's second next): it finds the slot, and after the first invocation began it is refused (errReinvoked); the loop, finding the began word set, can seal nothing and releases nothing. (261 states, 4 s) |
| `caps-release-retry` | ci | A retry-safe attempt is never released (a release after a cancel is the finding release-unmarked): two drivers and two crashes or re-runs, so the lookup finds the slot and every call that began stays counted. (4962 states, 11 s) |
| `caps-resolve` | ci | ResolveHalt records a halted marked attempt as not happened (decision 10, as amended) at any point of the winner's run, even after a crash: it records a result and releases nothing. It passes by construction (the action changes no state of the ledger); the check that releasing would be unsafe is the finding resolve-live-winner. (37 states, 7 s) |
| `caps-same-attempt` | ci | Two drivers, one of them re-run once, work on one retry-safe attempt (an Idempotent tool: no claim): whichever slot wins, the other finds it by its lookup, so the attempt has one live slot. (2315 states, 8 s) |
| `caps-stale-read` | ci | Two drivers whose reads may be any prefix of the ledger (A2 allows a stale read): a stale last slot only costs a lost insert and a re-read. (210 states, 6 s) |
| `caps-stale-same` | ci | Two drivers of one retry-safe attempt, one re-run, stale reads: the lookup in a stale prefix misses the other's slot, and the insert at its length then loses, so the attempt keeps one live slot. (3190 states, 9 s) |
| `caps-waiver` | ci | The second attempt carries a waiver: its slot is written over the limit (over), the total is above the limit only by that slot, and the first attempt's slot stays within it. (246 states, 8 s) |
| `caps-window-two` | ci | Two windows, two drivers of one retry-safe attempt, one tick and one re-run: both read the window from the one intent, so the attempt has one live slot in one ledger. (11855 states, 19 s) |
| `caps-window` | ci | Two windows and a clock that ticks: a crash after the intent and a resume after the tick read the window from the intent, so the slot is in the intent's window and the attempt is counted once. (129 states, 6 s) |
| `deep-limit-three` | nightly | Three drivers and amounts of 1, 2 and 2 against a limit of 3: the order of the slots decides which two fit, and a waiver on the third lets it over. (14292 states, 3 s) |
| `deep-marked-cancel-three` | nightly | Three marked attempts, up to two of them cancelled before they begin (release, then void), no crash. (4770009 states, 24 min) |
| `deep-marked-crash-three` | nightly | Two marked attempts with their loops, three drivers, one crash, one cancel, one stray void and one reconcile pass. (7760111 states, 22 min) |
| `deep-marked-reconcile-three` | nightly | Three marked attempts, one voided without a release and reconciled by up to two passes while the others reserve, begin and cancel. (2548771 states, 12 min) |
| `deep-marked-reinvoke-three` | nightly | Three drivers, two marked attempts with their loops: second invocations of the claim winner's handler (a middleware's second next), seals and releases, with no crash: a release is written only by the loop, and never for a call that began. (2720022 states, 8 min) |
| `deep-mixed-three` | nightly | Three drivers: a marked attempt (with its loop, a second invocation, a crash and a release) beside a retry-safe attempt shared by two drivers, stale reads allowed: the release of one attempt races the reserves of the other. (17983292 states, 56 min) |
| `deep-race-stale-three` | nightly | Three drivers, no faults, stale reads: every interleaving of the race for the next slot name with reads of any prefix. (18441 states, 2 s) |
| `deep-race-three` | nightly | Three drivers, three attempts, no faults: every interleaving of the race for the next slot name, with the limit allowing two of three. (14760 states, 2 s) |
| `deep-same-crash1-three` | nightly | Three drivers, two of them on one retry-safe attempt, and one crash or re-run anywhere. (187719 states, 28 s) |
| `deep-same-crash2-three` | nightly | Three drivers on one retry-safe attempt and two crashes or re-runs. (203108 states, 27 s) |
| `deep-window-crash2` | nightly | Two drivers of one retry-safe attempt, two windows, two ticks and two crashes or re-runs: the window is the intent's in every step. (55297 states, 5 s) |
| `deep-window-marked` | nightly | Two marked attempts, two windows, a tick, a crash, a cancel and a stray void with the reconcile pass: a release goes to the ledger of the attempt's own window. (210053 states, 44 s) |
| `deep-window-three` | nightly | Three drivers on two attempts, two windows, skewed clocks, one tick and one crash: the index, the intents and the ledgers of both windows. (706618 states, 1 min) |

Shards and bounds. The `ci` configurations are one shard of the Models workflow (`caps`): the 18 `ci`
configurations with their vacuity runs, the 14 regressions and the 2 findings took under 2 minutes
in one `check.sh` run at `TLC_JOBS=4`. The nightly configurations are split by driver count and by
where the faults are placed (no fault, crashes or re-runs, second invocations, release and
reconcile, windows and clocks, stale reads), one file each, so any can run in its own process. Times
below are TLC's own at one worker on a shared machine: the largest are `deep-mixed-three`
(17,983,292 states, 56 min), `deep-marked-crash-three` (7,760,111 states, 22 min),
`deep-marked-cancel-three` (4,770,009 states, 24 min) and `deep-marked-reconcile-three` (2,548,771
states, 12 min); the others take under 10 minutes. The nightly job runs them one after another with
TLC's own workers (within its 240-minute cap). Every configuration also checks `SlotBoundNotHit`, so
`MaxSlots` is never the reason a run ends.

### Counterexample configurations

Each is in `caps/regress/` and must fail with its named property:

- `clock-check-on-resume` (`ResumedNeverClockRefused`): The clock bound is checked again when a call resumes with an intent: a call resumed after another driver recorded a later window is refused, though it only reads the window its intent fixed.
- `index-after-intent` (`IndexCoversIntents`): The window is inserted into the index after the intent is written: a crash between the two leaves an intent whose window the index does not hold, so the clock check does not see it.
- `insert-at-n2` (`Dense`): A driver inserts at n+2 instead of n+1: the ledger has a gap (a slot at n+2 before n+1), so the single-winner insert no longer orders the slots.
- `no-clock-check` (`IntentChecked`): The clock bound is not checked at the first intent: a driver a window behind the newest recorded one writes its intent, and its window can reset the cap.
- `release-by-invocation` (`NeverUndercount`): A second invocation of a marked call (a middleware's second next) releases the slot on its own proof that it did not begin, after the first invocation began (the tla-reviewer's trace): the release must come from the loop, after it sealed the began word.
- `release-no-dedupe` (`ReleaseOnce`): A release without the scan for an existing release of the slot: two reconcile passes (or a reconcile and a driver) release one slot twice, and the window under-counts.
- `reserve-no-lookup` (`ExactlyOnce`): A reserve without the lookup for a live slot of the attempt: a second driver, a retry or a middleware's second next reserves it again and the attempt is counted twice.
- `rollback-credit` (`NeverUndercount`): A saga's rollback releases the slot of a call that began: the window no longer counts a call that ran.
- `seal-after-begin` (`NeverUndercount`): The loop seals the began word without checking it: a call that began is sealed, released and voided, and the window no longer counts a call that ran (the loop must seal only a word that says none).
- `stale-cum-after` (`NoOvershoot`): A driver that lost the insert race checks its reservation against the cum_after it read first, not the last slot's it read again: two reservations that fit alone together exceed the limit.
- `store-no-a1` (`NeverUndercount`): A store whose insert overwrites a taken name (A1 broken): two drivers that read the same last slot both write slot n+1, the second erases the first's reservation, and the first's call begins uncounted.
- `store-no-a2` (`ExactlyOnce`): A store whose reads can show a slot without the ones below it (A2 broken): a re-run's lookup misses its own earlier slot and reserves the attempt a second time.
- `void-before-release` (`ReleaseBeforeVoid`): An attempt is voided before its release is written: a crash between the two leaves a voided attempt whose slot stays counted until the reconcile pass.
- `window-rederived` (`IntentStable`): A driver derives the window from its clock again after the intent (a retry after the window rolled over, a resume after a crash): it looks in a different ledger than the intent's, and can reserve twice.

### Findings

Each is in `caps/findings/` and fails with its named property until the design or the code is
fixed:

- `release-unmarked` (`NeverUndercount`): F1, open: a driver that cancels a retry-safe (Idempotent, no claim) attempt before its own begin releases the slot, though a second driver of the same tool-use ID has begun, or is about to begin, on that slot: its proof that it did not begin says nothing about the attempt, and the call ran with the window not counting it. PR4 must not release an unmarked attempt, or must fence the release.
- `resolve-live-winner` (`NeverUndercount`): F2, closed by decision 10 as amended: a ResolveHalt that releases the slot (the first draft of decision 10) while the claim winner is stalled, not crashed, and then begins: the call ran and the window does not count it. It rests on the premise of every halt resolution (no live driver), which is false for a stalled winner. ResolveHalt therefore releases nothing; this configuration shows why.

