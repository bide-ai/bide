Section: Fixed

The `bide-anchor` GCS tests no longer fail once the fake store's retention has passed the wall clock: the audit now reads the fake's clock in tests, so they no longer depend on the date they run on (test-only).
