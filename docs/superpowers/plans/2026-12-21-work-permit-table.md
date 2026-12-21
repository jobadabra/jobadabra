# Work permit: one table answers every question

Owner, 21 Dec 2026: "every user should have this set in his profile. Based on this data, every job, every question around the work permit should be clearly answered."

The AI only reads a question (which way it asks, which countries, which words mean yes and no). Code answers it from Nationality and the Work eligibility zones (`app-core/src/work-answer.js`, `desktop/lib/work-table.js`). A permit counts only in the countries of the person's own places. What the table cannot say is asked; a country outside the zones is asked once and kept as its own row.

## Progress
- [x] 1/2 the form fill, the card, asking a new country once (proof: app-core/src/work-answer.js)
- [x] 2/2 the form check and the application kit on the same table; scoring stays out (proof: desktop/lib/work-check.js)
