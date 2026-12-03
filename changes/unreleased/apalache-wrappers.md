Section: Fixed

The nightly Apalache checks of the claims and tool-call models work again: the typed wrappers and configurations had not followed the taint, separation-of-duties and certificate-bound approver changes, so every Apalache check failed before checking anything from 2026-10-16 on. Every pull request that changes a model now type-checks the wrappers and smoke-checks the inductive scope (**Models (Apalache typecheck)**). `LateVars` in `Claims.tla` also names the `checked` ghost now, which a late commit must leave unchanged.
