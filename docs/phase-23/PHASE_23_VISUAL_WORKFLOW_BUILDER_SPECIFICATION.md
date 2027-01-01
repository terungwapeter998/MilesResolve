# Phase 23: visual builder

`apps/console/public/configuration-views.js`. **It has never been rendered in a browser.** Only its syntax was
checked.

Written: node palette, SVG canvas, drag, connect by click or select list, zoom, pan, single selection, copy and
paste, undo and redo, arrange, find, settings forms from the schema, error and warning marks, test editor, version
comparison.
Keyboard: nodes are focusable, Enter selects, arrows move, Delete removes, Ctrl+Z, Y, C, V, Escape cancels.
Not built: multi-selection, minimap, localisation, right-to-left layout, simulation path highlighting.
The server limit of 40 nodes makes virtualisation unnecessary. The screen is not a control.
