/* Owner shelf percentage update control: no longer drawn (Saint Chevalier 2026-12-24 3:03 AM CT: the bottom-left
   "Update shelf percentages" notice should never be a pop-up).
   This file used to build a fixed bottom-left panel (#paragon-shelf-owner) with the "Update shelf percentages" button and a
   status line that said an old reading (older than 30 minutes) kept the bars hidden. It now draws nothing and calls nothing.
   The owner update ability stays on the server: POST /api/owner/paragon-capacity/refresh in the auth Worker is unchanged.
   The shelf bars read the feed themselves (base/sage-shelves.js) and stay at the last valid Paragon reading, like a gas
   station sign, until a newer valid reading arrives. */
