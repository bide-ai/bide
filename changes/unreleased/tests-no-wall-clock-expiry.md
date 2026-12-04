Section: Fixed

Tests that read the wall clock no longer expire with the test CAs or a pinned clock (test-only): the identity pre-flight, identity command, `bide-hsm` and certificate intake tests build their CAs around the clock they read instead of the fixed 2026-10-01 instant (they would have failed from 2027-07-03 and 2027-10-01), and the client certificate reload test starts its clock at the real time (it would have failed from 2030-03-17).
