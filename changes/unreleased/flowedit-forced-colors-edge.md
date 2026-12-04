Section: Fixed

The editor's Chrome theme tests no longer fail on Chrome 157 and later: in forced colors the dialog edge was always drawn in the system border color, but the test compared it with a probe taken outside the open dialog, where Chrome 157 resolves system colors in a different scheme; it now checks the edge on the dialog itself, in the system border color and at 3:1 contrast with the dialog fill.
